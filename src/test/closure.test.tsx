import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ClosureLetter, type LetterSource } from "@/components/desk/ClosureLetter";
import { closingRisk, closuresOf, matchDue, stageOf, withReserveOf } from "@/lib/desk/closure-log";
import { portfolioQuery } from "@/lib/desk/queries";
import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { demoDesk } from "@/lib/desk/session";
import type { DemoRole, DisputeRow } from "@/lib/desk/types";
import type { Ground } from "@/lib/risk";
import { Route } from "@/routes/_desk.closures";
import { openScreen, portfolio } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const TODAY = "2026-12-22";
const REASON = "Three requests for a reserve went unanswered.";
// Fjord: 108,000 still to be delivered, 12,000 held, 45 days' wait.
const input = { merchantId: "fjord", ground: "risk" as Ground, lastDay: "2027-02-22", lastDelivery: "2027-04-08", match: null, lang: "en" as const, reason: REASON, compliance: false };
const fjord = (status = "active") => {
  const p = portfolio();
  const v = p.merchants.find((x) => x.m.id === "fjord")!;
  v.m.status = status as typeof v.m.status;
  return { p, v };
};
const latest = () => closuresOf(sandbox.get().audit)[0]!;
const dispute = (over: Partial<DisputeRow> = {}): DisputeRow => ({ id: "d1", merchant_id: "fjord", ref: "DP-1", network: "visa", type: "dispute", reason: "not_received", amount: 3_000, payment_date: "2026-12-01", opened_on: "2026-12-20", reply_deadline: "2027-01-10", status: "open", outcome: null, sent_at: null, sent_by_name: null, ...over });

function setup(disputes: DisputeRow[] = []) {
  const { qc } = openScreen(Route, "closures", { disputes }, { m: "fjord" }, "risk_analyst");
  const as = (r: DemoRole) => ({ qc, desk: demoDesk(r) });
  return {
    plan: (r: DemoRole, over = {}) => DEMO_ACTIONS.planClosure(as(r), { ...input, ...over }),
    step: (r: DemoRole, step: Parameters<typeof DEMO_ACTIONS.stepClosure>[1]["step"], on?: string, reason = REASON) => DEMO_ACTIONS.stepClosure(as(r), { closureId: latest().id, step, reason, ...(on ? { on } : {}) }),
    /** What an approved decision to close does. */
    close: () => qc.setQueryData(portfolioQuery(demoDesk("risk_lead").workspaceId).queryKey, fjord("closed").p),
  };
}

describe("a closure from plan to final letter", () => {
  it("refuses short notice, a code that does not fit, and fraud without Compliance", async () => {
    const x = setup();
    expect(await x.plan("disputes_specialist")).toMatchObject({ ok: false, error: "forbidden" });
    for (const over of [{ lastDay: "2027-02-21" }, { lastDelivery: "2027-02-21" }, { match: 4 }, { reason: "Short" }, { ground: "fraud", lastDay: TODAY, lastDelivery: TODAY }]) expect(await x.plan("risk_analyst", over)).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.plan("risk_analyst", { ground: "fraud", lastDay: TODAY, lastDelivery: TODAY, compliance: true, match: 13 })).toMatchObject({ ok: true });
    expect(await x.plan("risk_analyst")).toMatchObject({ ok: false }); // one at a time
  });
  it("needs a second person, keeps to the plan, and holds back open disputes", async () => {
    const x = setup([dispute()]);
    await x.plan("risk_analyst");
    expect(latest().figures).toEqual({ futureDelivery: 108_000, claims: 0, negativeBalance: 0, reserve: 12_000 });
    expect(await x.step("risk_analyst", "approve")).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.step("risk_lead", "notice")).toMatchObject({ ok: false });
    expect(await x.step("risk_lead", "approve")).toMatchObject({ ok: true });
    expect(await x.step("risk_analyst", "notice")).toMatchObject({ ok: true });
    expect(stageOf(latest(), fjord().v, TODAY, 3_000)).toBe("notice");
    expect(stageOf(latest(), fjord().v, "2027-02-22", 3_000)).toBe("close");
    x.close();
    const shut = fjord("closed").v;
    expect(stageOf(latest(), shut, "2027-02-22", 3_000)).toBe("release");
    expect(await x.step("risk_lead", "release", "2027-04-07")).toMatchObject({ ok: false });
    expect(await x.step("risk_analyst", "release", "2027-04-08")).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.step("risk_lead", "release", "2027-04-08")).toMatchObject({ ok: true });
    expect(latest().releases).toEqual([{ by: "Tomasz Wrona", on: "2027-04-08", amount: 9_000, left: 3_000 }]);
    expect(await x.step("risk_lead", "release", "2027-04-09")).toMatchObject({ ok: false });
    // The dispute is still open after the last day for new ones, so nothing is finished.
    expect(stageOf(latest(), shut, "2027-08-06", 3_000)).toBe("release");
    expect(stageOf({ ...latest(), releases: [{ by: "x", on: "2027-08-06", amount: 12_000, left: 0 }] }, shut, "2027-08-06", 0)).toBe("final");
  });
  it("gives back the reserve that is held, not the one on the day of the plan", async () => {
    const x = setup();
    await x.plan("risk_analyst");
    await x.step("risk_lead", "approve");
    const raised = fjord("closed").v;
    raised.exposure.reserveHeld = 40_000;
    expect(withReserveOf(latest(), raised, TODAY).figures).toMatchObject({ futureDelivery: 108_000, reserve: 40_000 });
    // Still filling up: the target counts from the day it is full.
    raised.reserve = { ...raised.reserve!, target_balance: 90_000, full_on: "2027-01-10" };
    expect(withReserveOf(latest(), raised, "2027-01-09").figures.reserve).toBe(40_000);
    expect(withReserveOf(latest(), raised, "2027-01-10").figures.reserve).toBe(90_000);
  });
  it("can be stopped while the merchant still sells, not after", async () => {
    const x = setup();
    await x.plan("risk_analyst");
    await x.step("risk_lead", "approve");
    expect(await x.step("risk_analyst", "cancel")).toMatchObject({ ok: false, error: "forbidden" });
    x.close();
    expect(await x.step("risk_lead", "cancel")).toMatchObject({ ok: false, error: "invalid" });
  });
  it("starts the MATCH clock at the decision", async () => {
    const x = setup();
    await x.plan("risk_analyst", { match: 9 });
    expect(matchDue(latest())).toBeNull();
    await x.step("risk_lead", "approve");
    expect(matchDue(latest())).toBe("2026-12-27");
    expect(await x.step("risk_analyst", "match")).toMatchObject({ ok: true });
    expect(await x.step("risk_analyst", "match")).toMatchObject({ ok: false });
  });
  it("a closed merchant's risk is not forgotten", async () => {
    const x = setup();
    await x.plan("risk_analyst");
    await x.step("risk_lead", "approve");
    const audit = sandbox.get().audit;
    expect(closingRisk(fjord().p, audit)).toEqual({ count: 0, uncovered: 0 });
    expect(closingRisk(fjord("closed").p, audit)).toEqual({ count: 1, uncovered: 96_000 });
  });
});

describe("the letters", () => {
  const source: LetterSource = { ground: "risk", lastDay: "2027-02-22", lastDelivery: "2027-04-08", match: 9, lang: "en", figures: { futureDelivery: 108_000, claims: 0, negativeBalance: 0, reserve: 12_000 } };
  const read = (over: Partial<LetterSource> = {}, props: Partial<Parameters<typeof ClosureLetter>[0]> = {}) => {
    const { container, unmount } = render(<ClosureLetter c={{ ...source, ...over }} v={fjord().v} letter="notice" on={TODAY} {...props} />);
    const text = container.textContent ?? "";
    unmount();
    return text;
  };
  it("says when, why, what happens to the money, and that refunds need not wait", () => {
    const x = read();
    expect(x).toContain("On 22 February 2027 we will close your Northwind Payments account.");
    expect(x).toContain("8 April 2027€12,000");
    expect(x).toContain("You can refund a customer at any time. You do not have to wait until we pay your reserve back.");
    expect(x).toContain("MATCH");
    expect(x).toContain("Financial Services and Pensions Ombudsman");
  });
  it("gives nothing away where fraud is suspected, in either language", () => {
    for (const lang of ["en", "fr"] as const) {
      const x = read({ ground: "fraud", lastDay: TODAY, match: 3, lang });
      expect(x).not.toMatch(/fraud|suspect|soupç|MATCH|Mastercard|report a|signal/i);
    }
  });
  it("is written in the merchant's language, amounts and dates included", () => {
    const x = read({ lang: "fr" });
    expect(x).toContain("Le 22 février 2027, nous fermerons votre compte Northwind Payments.");
    expect(x).toMatch(/12\s000\s€/u);
    expect(x).not.toMatch(/\{|closure\./);
  });
  it("the release and final letters add up", () => {
    expect(read({}, { letter: "release", amount: 9_000, released: 9_000, on: "2027-04-08" })).toContain("We still hold €3,000. We will pay it back once the remaining disputes are settled.");
    expect(read({ figures: { ...source.figures, negativeBalance: 500 } }, { letter: "final", released: 11_500 })).toContain("We kept €500");
  });
});

it("plans a closure on screen: the letter follows the ground", async () => {
  setup();
  expect(await screen.findByText("We will close your payments account on 22 February 2027")).toBeInTheDocument();
  expect(screen.getByText(/Customers could claim €96,000 more than the reserve holds/)).toBeInTheDocument();
  const send = screen.getByRole("button", { name: "Send to the Risk Lead" });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("What happened, for the file"), { target: { value: REASON } });
  fireEvent.click(send);
  expect(await screen.findByText("Waiting for a Risk Lead.")).toBeInTheDocument();
  expect(latest()).toMatchObject({ lastDay: "2027-02-22", lastDelivery: "2027-04-08", ground: "risk" });
});
