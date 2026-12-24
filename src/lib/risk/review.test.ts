import { describe, expect, it } from "vitest";
import { latestReview, monthGrid, planReview, reviewTriggers, shiftMonth, type ReviewSignals } from "./index";

const calm: ReviewSignals = { sales14: 14000, salesPrior30: 30000, refundRate: 0.02, refundRateBefore: 0.02, deliveryDays: 20, deliveryDaysBefore: 20 };
const plan = (over: Partial<Parameters<typeof planReview>[0]>) => planReview({ band: "D", today: "2026-12-24", onboardedOn: "2026-01-01", lastReview: null, askedFor: null, triggers: [], ...over });

describe("what brings a review forward", () => {
  it("nothing, when nothing moved", () => expect(reviewTriggers(calm)).toEqual([]));
  it("sales at twice the month before, but not on tiny amounts", () => {
    expect(reviewTriggers({ ...calm, sales14: 28000 })).toEqual([{ kind: "sales_jump", times: 2 }]);
    expect(reviewTriggers({ ...calm, sales14: 27900 })).toEqual([]);
    expect(reviewTriggers({ ...calm, sales14: 2800, salesPrior30: 3000 })).toEqual([]);
    expect(reviewTriggers({ ...calm, salesPrior30: 0 })).toEqual([]);
  });
  it("refunds that are both high and rising", () => {
    expect(reviewTriggers({ ...calm, refundRate: 0.09, refundRateBefore: 0.05 })).toMatchObject([{ kind: "refund_spike" }]);
    expect(reviewTriggers({ ...calm, refundRate: 0.09, refundRateBefore: 0.08 })).toEqual([]);
    expect(reviewTriggers({ ...calm, refundRate: 0.07, refundRateBefore: 0.01 })).toEqual([]);
    expect(reviewTriggers({ ...calm, refundRate: 0.09, refundRateBefore: null })).toMatchObject([{ kind: "refund_spike", before: null }]);
  });
  it("delivery at least a week and a quarter longer", () => {
    expect(reviewTriggers({ ...calm, deliveryDays: 27 })).toEqual([{ kind: "longer_delivery", days: 27, before: 20 }]);
    expect(reviewTriggers({ ...calm, deliveryDays: 26 })).toEqual([]);
    expect(reviewTriggers({ ...calm, deliveryDays: 67, deliveryDaysBefore: 60 })).toEqual([]);
    expect(reviewTriggers({ ...calm, deliveryDays: 67, deliveryDaysBefore: null })).toEqual([]);
  });
});

describe("the next review", () => {
  const jump = [{ kind: "sales_jump" as const, times: 2.4 }];
  it("runs from the last one, by band", () => {
    expect(plan({ lastReview: "2026-12-10T10:00:00Z" })).toMatchObject({ due: "2027-01-09", state: "planned", every: 30 });
    expect(plan({ lastReview: "2026-11-01T10:00:00Z" })).toMatchObject({ due: "2026-12-01", state: "overdue" });
  });
  it("can be asked for sooner, never later", () => {
    expect(plan({ lastReview: "2026-12-20T10:00:00Z", askedFor: "2026-12-28" }).due).toBe("2026-12-28");
    expect(plan({ lastReview: "2026-12-20T10:00:00Z", askedFor: "2027-06-01" }).due).toBe("2027-01-19");
    // The merchant moved to a riskier band since: the shorter interval counts.
    expect(plan({ band: "E", lastReview: "2026-12-20T10:00:00Z", askedFor: "2027-01-18" }).due).toBe("2027-01-03");
  });
  it("without a review on record, keeps a cycle from the joining date", () => {
    expect(plan({ onboardedOn: "2026-12-01" }).due).toBe("2026-12-31");
    expect(plan({ onboardedOn: "2026-11-24" })).toMatchObject({ due: "2026-12-24", state: "now" });
    expect(plan({ onboardedOn: "2026-12-24" }).due).toBe("2027-01-23");
  });
  it("is today when something changed, unless someone just looked", () => {
    expect(plan({ onboardedOn: "2026-12-01", triggers: jump })).toMatchObject({ due: "2026-12-24", state: "now", triggers: jump });
    expect(plan({ lastReview: "2026-12-20T10:00:00Z", triggers: jump })).toMatchObject({ state: "planned", triggers: [] });
    expect(plan({ band: "A", lastReview: "2026-11-20T10:00:00Z", triggers: jump })).toMatchObject({ state: "now" });
  });
  it("the latest date to choose follows the band", () => expect([latestReview("E", "2026-12-24"), latestReview("A", "2026-12-24")]).toEqual(["2027-01-07", "2027-12-24"]));
});

it("a calendar page holds whole weeks from Monday", () => {
  const dec = monthGrid("2026-12");
  expect([dec[0], dec.at(-1), dec.length]).toEqual(["2026-11-30", "2027-01-03", 35]);
  expect(monthGrid("2027-02")).toHaveLength(28);
  expect([shiftMonth("2026-12", 1), shiftMonth("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
});
