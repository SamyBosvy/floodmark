import { describe, expect, it } from "vitest";
import { allowedEvents, causesOf, monthFigures, nextMonth, planProgress, planState, startRatios, targetOf, type PlanDay, type PlanDispute, type PlanProgress } from ".";

const day = (d: string, channel: string, payment_count: number, visa_payments: number): PlanDay => ({ day: d, channel, payment_count, visa_payments });
const many = (n: number, over: Partial<PlanDispute>): PlanDispute[] => Array.from({ length: n }, () => ({ opened_on: "2026-11-10", network: "visa", type: "dispute", reason: "not_received", ...over }));
// Each month: 200 online payments, 100 of them Visa, and 50 on the card reader, 20 of them Visa.
const days = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].flatMap((m) => [day(`${m}-05`, "online", 200, 100), day(`${m}-06`, "card_reader", 50, 20), day(`${m}-07`, "invoice", 9, 0)]);

describe("a month, counted as the schemes count it", () => {
  it("Visa: with fraud reports, on this month's online payments. Mastercard: chargebacks only, on last month's cards", () => {
    const m = monthFigures(days, [...many(2, {}), ...many(1, { type: "fraud_report" }), ...many(3, { network: "mastercard" }), ...many(4, { network: "mastercard", type: "fraud_report" }), ...many(5, { opened_on: "2026-10-31" })], "2026-11");
    expect(m.visa).toEqual({ events: 3, payments: 100, ratio: 0.03 });
    expect(m.mastercard).toEqual({ events: 3, payments: 130, ratio: 3 / 130 });
  });
  it("crosses years and survives a month without sales", () => {
    expect([nextMonth("2026-12"), nextMonth("2026-01", -1)]).toEqual(["2027-01", "2025-12"]);
    expect(monthFigures([], many(2, {}), "2026-11").visa.ratio).toBe(0);
  });
});

describe("targets", () => {
  it("fall in a straight line to the watch line and stay there", () => {
    expect([1, 2, 3, 4].map((n) => Number(targetOf(0.0365, n, 3).toFixed(4)))).toEqual([0.0265, 0.0165, 0.0065, 0.0065]);
    expect(targetOf(0.002, 1, 3)).toBe(0.0065);
  });
  it("say how many disputes that leaves, never fewer than the desk judges", () => {
    expect(allowedEvents(0.03, 200)).toBe(5); // six would be exactly 3%
    expect(allowedEvents(0.0265, 200)).toBe(5);
    expect(allowedEvents(0.0065, 100)).toBe(2);
  });
  it("start from the worse of the last two months", () => {
    const [a, b] = [monthFigures(days, many(5, {}), "2026-11"), monthFigures(days, many(2, { opened_on: "2026-12-03" }), "2026-12")];
    expect(startRatios(a, b)).toEqual({ visa: 0.05, mastercard: 0 });
  });
});

describe("progress", () => {
  const plan = { first: "2026-09", length: 3, start: { visa: 0.065, mastercard: 0 } };
  const on = (month: string, n: number, over: Partial<PlanDispute> = {}) => many(n, { opened_on: `${month}-15`, ...over });
  it("judges finished months and only shows the running one", () => {
    const p = planProgress(plan, days, [...on("2026-09", 4), ...on("2026-10", 5), ...on("2026-11", 4), ...on("2026-12", 9)], "2026-12-25");
    expect(p.map((m) => [m.month, m.verdict, m.clean])).toEqual([["2026-09", "met", false], ["2026-10", "missed", false], ["2026-11", "missed", false], ["2026-12", "running", false]]);
    expect(planState(p)).toEqual({ state: "off", clean: 0 });
    expect(planState(p.slice(0, 2))).toEqual({ state: "behind", clean: 0 });
    expect(planState(p.slice(0, 1))).toEqual({ state: "on", clean: 0 });
    expect(planState([])).toEqual({ state: "started", clean: 0 });
  });
  it("a miss on one scheme is a miss", () => {
    const [m] = planProgress(plan, days, on("2026-09", 3, { network: "mastercard" }), "2026-10-01");
    expect(m).toMatchObject({ met: { visa: true, mastercard: false }, verdict: "missed" });
  });
  it("is solved after three clean months in a row, and one bad month starts the count again", () => {
    const month = (clean: boolean): PlanProgress => ({ ...planProgress(plan, days, [], "2026-10-01")[0]!, clean });
    expect(planState([month(true), month(true)])).toEqual({ state: "on", clean: 2 });
    expect(planState([month(true), month(true), month(true)])).toEqual({ state: "solved", clean: 3 });
    expect(planState([month(true), month(true), month(false), month(true)]).clean).toBe(1);
  });
});

it("finds the causes of the last 90 days", () => {
  const c = causesOf([...many(3, { reason: "fraud", type: "fraud_report" }), ...many(1, {}), ...many(9, { opened_on: "2026-07-01" })], "2026-12-25");
  expect(c).toEqual([{ reason: "fraud", count: 3, share: 0.75 }, { reason: "not_received", count: 1, share: 0.25 }]);
});
