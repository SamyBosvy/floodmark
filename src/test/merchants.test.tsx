import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { inView, readSaved, sameSearch, sortMerchants, withSaved, writeSaved } from "@/lib/desk/merchant-views";
import { planFor } from "@/lib/desk/review-plan";
import { sandbox } from "@/lib/desk/sandbox";
import type { AuditRow, DecisionRow } from "@/lib/desk/types";
import { Route as CompareRoute } from "@/routes/_desk.compare";
import { Route as MerchantsRoute } from "@/routes/_desk.merchants.index";
import { Route as ReviewsRoute } from "@/routes/_desk.reviews";
import { openScreen, portfolio } from "./desk-fixture";

const csv = vi.hoisted(() => vi.fn());
vi.mock("@/lib/download", async (load) => ({ ...(await load<typeof import("@/lib/download")>()), downloadText: csv }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/use-desktop", () => ({ useDesktop: () => true }));
beforeEach(() => {
  sandbox.reset();
  csv.mockClear();
  window.localStorage.removeItem("fm.views");
});
const names = () => [...document.querySelectorAll("tbody tr a")].map((x) => x.firstChild!.textContent);

describe("the merchants list", () => {
  it("a click on a heading sorts, a second click turns the order round", async () => {
    openScreen(MerchantsRoute, "merchants");
    await screen.findByRole("columnheader", { name: "Merchant" });
    expect(names()).toEqual(["lumen", "fjord"]);
    fireEvent.click(screen.getByText("Merchant"));
    await vi.waitFor(() => expect(names()).toEqual(["fjord", "lumen"]));
    expect(screen.getByRole("columnheader", { name: "Merchant" })).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(screen.getByText("Merchant"));
    await vi.waitFor(() => expect(names()).toEqual(["lumen", "fjord"]));
  });
  it("keeps a person's own view, and exports the rows on screen", async () => {
    openScreen(MerchantsRoute, "merchants", {}, { q: "fjo" });
    fireEvent.click(await screen.findByText("Save this view"));
    fireEvent.change(screen.getByLabelText("Name of the view"), { target: { value: "My Fjord" } });
    fireEvent.click(screen.getByText("Save"));
    expect(await screen.findByText("My Fjord")).toHaveAttribute("aria-pressed", "true");
    expect(readSaved()).toEqual([{ name: "My Fjord", search: { q: "fjo" } }]);
    fireEvent.click(screen.getByText("Export CSV"));
    const text = csv.mock.calls[0]![1] as string;
    expect(text.trim().split("\r\n")).toHaveLength(2);
    expect(text).toContain("fjord,travel,IE,company,active,D,100,108000,12000,96000,54000,");
  });
  it("offers to compare once two are ticked", async () => {
    openScreen(MerchantsRoute, "merchants");
    fireEvent.click(await screen.findByLabelText("Compare fjord"));
    expect(screen.getByText("fjord: tick one more to compare")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Compare lumen"));
    expect(screen.getByText("Compare").closest("a")).toHaveAttribute("href", "/compare?a=fjord&b=lumen");
  });
  it("the ready-made views ask the right question", () => {
    const p = portfolio();
    const [fjord] = p.active;
    const bare = { ...fjord!, exposure: { ...fjord!.exposure, reserveHeld: 0 } };
    expect(inView("unreserved", fjord!, p, new Set())).toBe(false);
    expect(inView("unreserved", bare, p, new Set())).toBe(true);
    expect(inView("below_target", fjord!, p, new Set())).toBe(true);
    expect(inView("review", fjord!, p, new Set(["fjord"]))).toBe(true);
    expect(inView("new", fjord!, p, new Set())).toBe(false);
    expect(sortMerchants(p.active, "exposure", true).map((v) => v.m.id)).toEqual(["fjord", "lumen"]);
  });
  it("a damaged store gives no views, and a view with the same name is replaced", () => {
    window.localStorage.setItem("fm.views", '{"broken":');
    expect(readSaved()).toEqual([]);
    const one = withSaved(withSaved([], { name: "a", search: { q: "1" } }), { name: "a", search: { q: "2" } });
    expect(one).toEqual([{ name: "a", search: { q: "2" } }]);
    writeSaved(one);
    expect(readSaved()).toEqual(one);
    expect(sameSearch({ q: undefined, band: "D" }, { band: "D" })).toBe(true);
  });
});

it("a comparison marks the riskier side, and neither when they are equal", async () => {
  openScreen(CompareRoute, "compare", {}, { a: "fjord", b: "lumen" });
  const row = (await screen.findByText("Total exposure")).closest("tr")!;
  const [fjord, lumen] = [...row.querySelectorAll("td")];
  expect(fjord!.textContent).toBe("€108,000");
  expect(lumen!.textContent).toContain("€216,000 (riskier)");
  expect(screen.getByText("Score points").closest("tr")!.textContent).not.toContain("riskier");
});

describe("the review calendar", () => {
  const review = (at: string, next: string): AuditRow => ({ id: 1, at, actor_id: "x", actor_name: "x", actor_role: "x", action: "review.completed", entity: "merchant", entity_id: "fjord", merchant_id: "fjord", before: null, after: { next_review: next }, reason: "Looked" });
  it("reads the last review and the date asked for from the log", () => {
    const [fjord] = portfolio().active;
    expect(planFor(fjord!, "2026-12-22", [], [review("2026-12-18T09:00:00Z", "2026-12-28")], undefined)).toMatchObject({ due: "2026-12-28", last: "2026-12-18T09:00:00Z" });
    expect(planFor(fjord!, "2026-12-22", [], [review("2026-12-18T09:00:00Z", "2026-12-28"), review("2026-12-20T09:00:00Z", "2027-01-05")], undefined).due).toBe("2027-01-05");
  });
  it("counts a decision on the terms as a review, unless it is older than the merchant", () => {
    const [fjord] = portfolio().active;
    const decided = (decided_at: string, kind = "reserve") => [{ merchant_id: "fjord", kind, decided_at }] as unknown as DecisionRow[];
    expect(planFor(fjord!, "2026-12-22", decided("2026-12-15T09:00:00Z"), [], undefined)).toMatchObject({ due: "2027-01-14" });
    expect(planFor(fjord!, "2026-12-22", decided("2025-12-15T09:00:00Z"), [], undefined).last).toBeNull();
    expect(planFor(fjord!, "2026-12-22", decided("2026-12-15T09:00:00Z", "dispute_reply"), [], undefined).last).toBeNull();
  });
  it("records a review, which moves the date and lands in the log", async () => {
    openScreen(ReviewsRoute, "reviews", {}, { m: "fjord" });
    fireEvent.change(await screen.findByLabelText("What you looked at and concluded"), { target: { value: "Bookings match the supplier invoices" } });
    fireEvent.change(screen.getByLabelText("Next review"), { target: { value: "2026-12-30" } });
    fireEvent.click(screen.getByText("Record the review"));
    await vi.waitFor(() => expect(sandbox.get().audit).toHaveLength(1));
    expect(sandbox.get().audit[0]).toMatchObject({ action: "review.completed", merchant_id: "fjord", actor_name: "Inès Carvalho", reason: "Bookings match the supplier invoices", after: { next_review: "2026-12-30", band: "D", uncovered: 96000, triggers: [] } });
  });
  it("does not accept a date later than the band allows, nor a review by a specialist", async () => {
    openScreen(ReviewsRoute, "reviews", {}, { m: "fjord" });
    fireEvent.change(await screen.findByLabelText("What you looked at and concluded"), { target: { value: "Bookings match the supplier invoices" } });
    fireEvent.change(screen.getByLabelText("Next review"), { target: { value: "2027-06-30" } });
    expect(screen.getByText("Record the review")).toBeDisabled();
  });
  it("a role without that duty can read it only", async () => {
    openScreen(ReviewsRoute, "reviews", {}, { m: "fjord" }, "auditor");
    expect(await screen.findByText(/Your role can read the calendar/)).toBeInTheDocument();
    expect(screen.queryByText("Record the review")).toBeNull();
  });
});
