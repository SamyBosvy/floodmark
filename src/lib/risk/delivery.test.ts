import { describe, expect, it } from "vitest";
import { ledgerOf, portfolioLedger, raiseTriggers, type RaiseInputs, type TrendDay } from ".";

const TODAY = "2026-12-25";
const sale = (day: string, sales_eur: number, share = 1, days = 20, channel = "online"): TrendDay => ({ day, channel, payment_count: 1, sales_eur, refunds_eur: 0, share_delivered_later: share, avg_days_to_delivery: days });

describe("the ledger", () => {
  it("puts each day's sales on the day they are due, and leaves out what has arrived", () => {
    const l = ledgerOf([sale("2026-12-24", 100, 0.5), sale("2026-12-10", 60), sale("2026-12-04", 999), sale("2026-12-20", 500, 1, 20, "invoice")], TODAY, 40);
    // Due on 13 January (50) and on 30 December (60). The sale of the 4th arrived on the 24th.
    expect(l).toMatchObject({ total: 110, last: "2027-01-13" });
    expect(l.steps.map((s) => [s.from, s.due, s.left, s.uncovered])).toEqual([["2026-12-25", 60, 50, 70], ["2027-01-01", 0, 50, 10], ["2027-01-08", 50, 0, 10]]);
  });
  it("uses longer steps for a long wait, and is empty without open orders", () => {
    const l = ledgerOf([sale("2026-12-24", 100, 1, 300)], TODAY, 0, 10);
    expect(l.steps.length).toBeLessThanOrEqual(10);
    expect(l.steps.reduce((s, x) => s + x.due, 0)).toBe(100);
    expect(ledgerOf([], TODAY, 0)).toEqual({ total: 0, last: null, steps: [] });
  });
  it("adds merchants up to the same money the exposure counts", () => {
    const l = portfolioLedger([{ perDay: 100, days: 10.5, reserve: 0 }, { perDay: 10, days: 40, reserve: 0 }], TODAY);
    expect(l.total).toBeCloseTo(1_450);
    expect(l.steps.reduce((s, x) => s + x.due, 0)).toBeCloseTo(1_450);
  });
});

describe("the triggers", () => {
  const calm: RaiseInputs = { futureNow: 20_000, future4: 20_000, daysNow: 30, days8: 30, target: 10_000, uncovered: 12_000, reserve: 8_000 };
  const kinds = (over: Partial<RaiseInputs>) => raiseTriggers({ ...calm, ...over }).map((x) => x.kind);
  it("stay quiet when nothing has changed", () => expect(kinds({})).toEqual([]));
  it("fire on growth, on a longer wait and on a thin reserve", () => {
    expect(kinds({ futureNow: 25_000 })).toEqual(["growth"]);
    expect(kinds({ futureNow: 24_999 })).toEqual([]);
    expect(kinds({ daysNow: 37.5 })).toEqual(["longer"]);
    expect(kinds({ reserve: 4_999 })).toEqual(["thin"]);
    expect(kinds({ reserve: 4_999, uncovered: 9_999 })).toEqual([]);
  });
  it("ignore small amounts and merchants without a past", () => {
    expect(kinds({ futureNow: 4_000, future4: 100, daysNow: 90 })).toEqual([]);
    expect(kinds({ future4: 0, days8: 0 })).toEqual([]);
  });
});
