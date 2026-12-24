import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { creditReviews, creditState } from "@/lib/desk/credit-log";
import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { demoDesk } from "@/lib/desk/session";
import type { DemoRole } from "@/lib/desk/types";
import type { CreditAccounts } from "@/lib/risk";
import { Route } from "@/routes/_desk.credit";
import { Route as MemoRoute } from "@/routes/_desk.credit-memo.$reviewId";
import { openScreen, portfolio } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const TODAY = "2026-12-22";
// Fjord: 108,000 at risk, 12,000 held, band D.
const accounts: CreditAccounts = { yearEnd: "2025-12-31", basis: "filed", revenue: 600_000, netProfit: -60_000, cash: 30_000, currentAssets: 90_000, currentLiabilities: 100_000, equity: 40_000 };
const REASON = "Bookings run 45 days ahead and cash is thin.";
const input = { merchantId: "fjord", accounts, reserve: 108_000, conditions: ["accounts" as const], reason: REASON };
const fjord = () => portfolio().merchants.find((v) => v.m.id === "fjord")!;
const latest = () => creditReviews(sandbox.get().audit)[0]!;

function setup(role: DemoRole = "risk_analyst") {
  const { qc } = openScreen(Route, "credit", {}, { m: "fjord" }, role);
  const as = (r: DemoRole) => ({ qc, desk: demoDesk(r) });
  return { submit: (r: DemoRole, over = {}) => DEMO_ACTIONS.submitCredit(as(r), { ...input, ...over }), decide: (r: DemoRole, over = {}) => DEMO_ACTIONS.decideCredit(as(r), { reviewId: latest().id, outcome: "approved", seats: ["risk", "finance", "compliance"], reason: REASON, ...over }) };
}

describe("who does what", () => {
  it("keeps the desk's own figures and result, not the caller's", async () => {
    const x = setup();
    expect(await x.submit("disputes_specialist")).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.submit("risk_analyst", { reason: "Too short" })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.submit("risk_analyst", { reserve: 200_000 })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.submit("risk_analyst", { accounts: { ...accounts, cash: 95_000 } })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.submit("risk_analyst", { reserve: 54_000 })).toMatchObject({ ok: true });
    expect(latest()).toMatchObject({ by: "Inès Carvalho", grade: "weak", standard: 108_000, reserve: 54_000, figures: { ead: 108_000, uncovered: 96_000, band: "D" }, decision: null });
    expect(await x.submit("risk_analyst")).toMatchObject({ ok: false }); // one at a time
  });
  it("a lead cannot decide on their own review", async () => {
    const x = setup();
    await x.submit("risk_lead");
    expect(await x.decide("risk_lead")).toMatchObject({ ok: false, error: "forbidden" });
  });
  it("needs a quorum above the limit, and decides once", async () => {
    const x = setup();
    await x.submit("risk_analyst");
    expect(await x.decide("risk_analyst")).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.decide("risk_lead", { seats: ["risk", "finance"] })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.decide("risk_lead")).toMatchObject({ ok: true });
    expect(await x.decide("risk_lead", { outcome: "declined" })).toMatchObject({ ok: false, error: "invalid" });
    expect(latest().decision).toMatchObject({ outcome: "approved", by: "Tomasz Wrona", seats: ["risk", "finance", "compliance"] });
  });
  it("an approval runs out: 180 days in band D", async () => {
    const x = setup();
    expect(creditState(fjord(), undefined, TODAY)).toBe("needed");
    await x.submit("risk_analyst");
    expect(creditState(fjord(), latest(), TODAY)).toBe("waiting");
    await x.decide("risk_lead");
    const r = { ...latest(), decision: { ...latest().decision!, at: "2026-06-25T09:00:00Z" } };
    expect(creditState(fjord(), r, TODAY)).toBe("valid");
    r.decision.at = "2026-06-24T09:00:00Z";
    expect(creditState(fjord(), r, TODAY)).toBe("expired");
  });
});

it("fills in the example, reads the accounts, warns below the standard terms and sends to the committee", async () => {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Fill in example accounts" }));
  const ask = await screen.findByLabelText("Reserve to ask for, €");
  fireEvent.change(ask, { target: { value: "12000" } });
  expect(screen.getByText(/below the standard terms/)).toBeInTheDocument();
  const send = screen.getByRole("button", { name: "Send to the committee" });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Why these terms"), { target: { value: REASON } });
  fireEvent.click(send);
  expect(await screen.findByText("Waiting for the committee. A Risk Lead records its decision.")).toBeInTheDocument();
  expect(latest().reserve).toBe(12_000);
});

it("the memo opens with the request and says what a failure would cost", async () => {
  const x = setup("risk_lead");
  await x.submit("risk_analyst", { reserve: 54_000 });
  await x.decide("risk_lead");
  const { id } = latest();
  const audit = sandbox.get().audit;
  document.body.innerHTML = "";
  const { qc } = openScreen(MemoRoute, `credit-memo/${id}`, {}, {}, "risk_lead", "credit-memo/$reviewId");
  const { auditQuery } = await import("@/lib/desk/queries");
  qc.setQueryData(auditQuery(demoDesk("risk_lead").workspaceId).queryKey, audit);
  expect(await screen.findByText("Keep fjord with a reserve of €54,000")).toBeInTheDocument();
  expect(screen.getByText("Customers could claim back €108,000. Northwind holds €12,000, so it would lose €96,000. With a reserve of €54,000 in place the loss would be €54,000.")).toBeInTheDocument();
  expect(screen.getByText("This is €54,000 below the standard terms of €108,000.")).toBeInTheDocument();
  expect(screen.getByText(/Present: Risk, Finance, Compliance/)).toBeInTheDocument();
});
