import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { merchantYearQuery } from "@/lib/desk/queries";
import { raisesOf } from "@/lib/desk/raises";
import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { demoDesk } from "@/lib/desk/session";
import type { TrendRow } from "@/lib/desk/types";
import { Route } from "@/routes/_desk.deliveries";
import { openScreen, portfolio } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
// Undelivered money doubled for Fjord in four weeks. Lumen has no history.
const row = (id: string, late: number[]): TrendRow => ({ merchant_id: id, sales_30: late, online_sales_30: late, online_count_30: late, late_sales_30: late, late_days_30: late.map((x) => x * 45), refunds_30: late.map(() => 0) });
const trend = [row("fjord", [36_000, 36_000, 36_000, 36_000, 36_000, 36_000, 72_000, 72_000, 72_000, 72_000])];

function setup(role: Parameters<typeof demoDesk>[0] = "risk_analyst") {
  const { qc } = openScreen(Route, "deliveries", { trend }, {}, role);
  const p = portfolio();
  for (const v of p.active) qc.setQueryData(merchantYearQuery(v.m.id, p.today).queryKey, []);
  return { qc, desk: demoDesk(role) };
}

it("prepares the raise and sends it to a second person", async () => {
  setup();
  expect(await screen.findByText(/grew from €54,000 to €108,000/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Send 1 raise for approval" }));
  expect(await screen.findByText("No trigger has fired, or every raise is already under review.")).toBeTruthy();
  const [d] = [...sandbox.get().decisions.values()];
  expect(d).toMatchObject({ merchant_id: "fjord", status: "Submitted", kind: "reserve", proposal: { type: "fixed" }, checker_id: null });
  expect(d!.reason).toContain("Prepared by the delivery triggers.");
  expect(sandbox.get().reserves.size).toBe(0); // nothing is held before the approval
});

it("never sends one for a merchant without a trigger, or for a role that may not propose", async () => {
  const c = setup();
  expect(await DEMO_ACTIONS.sendRaises(c, { merchantIds: ["lumen"], locale: "en" })).toMatchObject({ ok: true, data: { done: [], failed: 1 } });
  expect(await DEMO_ACTIONS.sendRaises({ ...c, desk: demoDesk("disputes_specialist") }, { merchantIds: ["fjord"], locale: "en" })).toMatchObject({ ok: false, error: "forbidden" });
});

it("leaves sole traders to a person, and counts a reserve that is on its way", () => {
  const p = portfolio();
  const v = p.merchants.find((x) => x.m.id === "fjord")!;
  v.m.legal_form = "sole_trader";
  expect(raisesOf(p, trend, [])[0]).toMatchObject({ byHand: true });
  v.reserve = { ...v.reserve!, target_balance: 1_000_000 };
  expect(raisesOf(p, trend, [])).toEqual([]);
});
