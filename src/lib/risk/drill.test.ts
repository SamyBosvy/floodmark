import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS as T, NO_SHOCK, SCENARIOS, isShocked, runDrill, scenarioInputs, shockFromText, shockOf, shockToText, type DrillInputs } from ".";

const M: DrillInputs = { avgDailyOnlineSales30: 4000, shareDeliveredLater: 0.6, avgDaysToDelivery: 45, disputeValue90: 900, winRate: 0.5, sales30: 150000, refunds30: 3000, negativeBalance: 100, reserveHeld: 12000, band: "D", avgOnlineTicket: 800, avgDailyPayout: 4000 } as unknown as DrillInputs;

describe("custom scenarios", () => {
  it("the named scenarios are what they always were", () => {
    expect(scenarioInputs(M, "fails_today")).toEqual(M);
    expect(scenarioInputs(M, "deliveries_stop")).toEqual({ ...M, avgDaysToDelivery: 45 + T.drillDeliveryStopDays });
    expect(scenarioInputs(M, "card_testing")).toEqual({ ...M, disputeValue90: 900 + 4000 * 30 * T.drillCardTestingShare, winRate: 0 });
    const holiday = scenarioInputs(M, "holiday_spike");
    expect(holiday.avgDailyOnlineSales30).toBeCloseTo(4000 * T.drillHolidayMultiplier, 6);
    expect(holiday.refunds30).toBeCloseTo(3000 * T.drillHolidayMultiplier, 6);
    expect(holiday.winRate).toBe(0.5);
  });
  it("a hand-made shock equal to a named one gives the same drill", () => {
    for (const s of SCENARIOS) expect(runDrill(M, shockOf(s))).toEqual(runDrill(M, s));
  });
  it("adds up: 20% more sales and 15 days of delay on 4,000 x 60% x 45", () => {
    const e = runDrill(M, { ...NO_SHOCK, sales: 0.2, slipDays: 15 }).exposure;
    expect(e.futureDelivery).toBeCloseTo(4800 * 0.6 * 60, 6);
  });
  it("survives a link, and a broken link cannot push it past its limits", () => {
    const s = { sales: -0.35, refunds: 1.5, slipDays: 21, fraud: 0.07 };
    expect(shockFromText(shockToText(s))).toEqual(s);
    expect(shockFromText("9999_abc_-4")).toEqual({ sales: 2, refunds: 0, slipDays: 0, fraud: 0 });
    expect(isShocked(shockFromText(undefined))).toBe(false);
  });
});
