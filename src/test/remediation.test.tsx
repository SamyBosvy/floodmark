import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { auditQuery, merchantYearQuery } from "@/lib/desk/queries";
import { exampleCandidates, plansOf } from "@/lib/desk/remediation-log";
import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { demoDesk } from "@/lib/desk/session";
import type { AuditRow, DailyRow, DemoRole, DisputeRow } from "@/lib/desk/types";
import { Route } from "@/routes/_desk.plans";
import { openScreen, portfolio } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const NOTE = "Fjord agreed to ship with tracking from January.";
const day = (d: string): DailyRow => ({ merchant_id: "fjord", day: d, channel: "online", payment_count: 200, visa_payments: 100, sales: 1, refunds: 0, card_sales: 1, card_refunds: 0, failed_count: 0, share_delivered_later: 0, avg_days_to_delivery: 0, loaded_at: "" }) as unknown as DailyRow;
const months = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const disputes = (n: Record<string, number>): DisputeRow[] => Object.entries(n).flatMap(([m, k]) => Array.from({ length: k }, (_, i) => ({ id: `${m}${i}`, merchant_id: "fjord", ref: `DP-${m}-${i}`, network: "visa", type: "dispute", reason: "not_received", amount: 50, payment_date: `${m}-01`, opened_on: `${m}-10`, reply_deadline: "2027-01-10", status: "open", outcome: null, sent_at: null, sent_by_name: null }) as unknown as DisputeRow));

function setup(n: Record<string, number>, role: DemoRole = "risk_analyst", audit: unknown[] = []) {
  const { qc } = openScreen(Route, "plans", { disputes: disputes(n) }, { m: "fjord" }, role);
  qc.setQueryData(merchantYearQuery("fjord", portfolio().today).queryKey, months.map((m) => day(`${m}-05`)));
  if (audit.length) sandbox.change((c) => void (c.audit = audit as AuditRow[]));
  if (audit.length) qc.setQueryData(auditQuery(demoDesk(role).workspaceId).queryKey, audit as AuditRow[]);
  const as = (r: DemoRole) => ({ qc, desk: demoDesk(r) });
  return {
    start: (r: DemoRole, over = {}) => DEMO_ACTIONS.startPlan(as(r), { merchantId: "fjord", length: 3, causes: ["not_received"], measures: [{ key: "tracking", due: "2027-01-05" }], lang: "en", note: NOTE, ...over }),
    step: (r: DemoRole, input: object) => DEMO_ACTIONS.stepPlan(as(r), { planId: plansOf(sandbox.get().audit)[0]!.id, ...input } as Parameters<typeof DEMO_ACTIONS.stepPlan>[1]),
  };
}

describe("an improvement plan", () => {
  it("starts from counted figures, and only with fixes that fit the cause", async () => {
    const x = setup({ "2026-11": 5, "2026-12": 3 });
    for (const over of [{ note: "Short" }, { length: 5 }, { measures: [] }, { measures: [{ key: "secure", due: "2027-01-05" }] }, { measures: [{ key: "tracking", due: "2026-12-01" }] }, { measures: [{ key: "tracking", due: "2027-06-01" }] }]) expect(await x.start("risk_analyst", over)).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.start("risk_analyst")).toMatchObject({ ok: true });
    expect(plansOf(sandbox.get().audit)[0]).toMatchObject({ first: "2027-01", start: { visa: 0.05, mastercard: 0 }, note: NOTE });
    expect(await x.start("risk_analyst")).toMatchObject({ ok: false }); // one at a time
    expect(await x.step("disputes_specialist", { step: "measure", measure: "tracking" })).toMatchObject({ ok: true });
    expect(await x.step("disputes_specialist", { step: "measure", measure: "tracking" })).toMatchObject({ ok: false });
  });
  it("is refused for a merchant below the line", async () => {
    expect(await setup({}).start("risk_analyst")).toMatchObject({ ok: false, error: "invalid" });
  });
  it("needs another lead to end it, and is not solved before the months say so", async () => {
    const x = setup({ "2026-11": 5 });
    await x.start("risk_analyst");
    expect(await x.step("risk_analyst", { step: "end", outcome: "failed", reason: NOTE })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.step("risk_lead", { step: "end", outcome: "solved", reason: NOTE })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.step("risk_lead", { step: "end", outcome: "failed", reason: NOTE })).toMatchObject({ ok: true });
    expect(plansOf(sandbox.get().audit)[0]!.ended).toMatchObject({ outcome: "failed" });
  });
});

const started = (first: string) => [{ id: 1, at: "2026-08-26T09:00:00Z", action: "remediation.started", entity: "remediation", entity_id: "Fjord", merchant_id: "fjord", actor_id: "someone", actor_name: "Mina", reason: NOTE, before: null, after: { plan: "p1", on: "2026-08-26", first, length: 3, start: { visa: 0.065, mastercard: 0 }, causes: ["not_received"], measures: [{ key: "tracking", due: "2026-09-10" }], lang: "en" } }];

describe("the page", () => {
  it("offers the fixes for the cause and starts a plan", async () => {
    setup({ "2026-11": 5, "2026-12": 3 });
    fireEvent.click(await screen.findByLabelText(/Send a tracking number/));
    expect(screen.queryByLabelText(/3-D Secure/)).toBeNull();
    fireEvent.change(screen.getByLabelText("What you agreed with the merchant"), { target: { value: NOTE } });
    fireEvent.click(screen.getByRole("button", { name: "Start the plan" }));
    expect(await screen.findByText("The plan has just started")).toBeTruthy();
  });
  it("says when a plan does not work and points to what protects Northwind", async () => {
    setup({ "2026-09": 6, "2026-10": 7, "2026-11": 8 }, "risk_lead", started("2026-09"));
    expect(await screen.findByText("The plan is not working")).toBeTruthy();
    expect(screen.getAllByText("Target missed").length).toBe(3);
    expect(screen.getByRole("link", { name: "Prepare a closure" })).toBeTruthy();
    expect(screen.getByText(/Late since/)).toBeTruthy();
  });
  it("lets a lead end a solved plan", async () => {
    setup({ "2026-09": 1 }, "risk_lead", started("2026-09"));
    expect(await screen.findByText("The problem is solved")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Three clean months, tracking is in place." } });
    fireEvent.click(screen.getByRole("button", { name: "End it: solved" }));
    expect(await screen.findByText(/^Ended by/)).toBeTruthy();
  });
});

it("finds examples from the figures of the day", () => {
  const t = portfolio().thresholds;
  const look = (n: Record<string, number>) => exampleCandidates(["fjord"], disputes(n), "2026-12-22", t);
  expect(look({ "2026-09": 4, "2026-10": 1, "2026-11": 2 })).toEqual({ works: [{ merchantId: "fjord", on: "2026-09-26" }], fails: [] });
  expect(look({ "2026-09": 4, "2026-10": 3, "2026-11": 5 })).toEqual({ works: [], fails: [{ merchantId: "fjord", on: "2026-09-26" }] });
  expect(look({ "2026-11": 5 })).toEqual({ works: [], fails: [] });
});
