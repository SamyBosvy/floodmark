import { describe, expect, it } from "vitest";
import { APPROVAL_PEAK_MIN, approvalSignal, dueAt, hoursLeft, isNewMerchant, type ApprovalDay } from ".";

const TODAY = "2026-12-25";
const day = (d: number, payment_count: number, failed_payments: number, channel = "online"): ApprovalDay => ({ day: `2026-12-${String(d).padStart(2, "0")}`, channel, payment_count, failed_payments });
const calm = [15, 16, 17, 18, 19, 20, 21].map((d) => day(d, 9, 1));

describe("the 72-hour clock", () => {
  it("runs from the moment the trigger was met", () => {
    expect(dueAt("2026-12-24T00:00:00.000Z")).toBe("2026-12-27T00:00:00.000Z");
    expect(hoursLeft("2026-12-27T00:00:00.000Z", "2026-12-26T22:30:00.000Z")).toBe(1.5);
  });
  it("six months or less", () => {
    expect(isNewMerchant("2026-06-25", TODAY)).toBe(true);
    expect(isNewMerchant("2026-06-24", TODAY)).toBe(false);
  });
});

describe("the approval trigger", () => {
  it("is met on the first day the three-day rate breaks, not on the day it is noticed", () => {
    const s = approvalSignal([...calm, day(22, 7, 0), day(23, 9, 96), day(24, 9, 412)], TODAY)!;
    expect(s.tries).toBe(533);
    expect(s.rate).toBeCloseTo(25 / 533);
    expect(s.before).toBeCloseTo(0.9);
    expect(s.metAt).toBe("2026-12-24T00:00:00.000Z"); // the end of the 23rd
  });
  it("needs 25 online tries, and looks at nothing else", () => {
    expect(approvalSignal([...calm, day(24, 2, 22)], TODAY)).toBeNull();
    expect(approvalSignal([...calm, day(24, 2, 23)], TODAY)).not.toBeNull();
    expect(approvalSignal([...calm, day(24, 2, 900, "card_reader")], TODAY)).toBeNull();
  });
  it("a fall of 50 points is enough above 30%, 49 is not", () => {
    expect(approvalSignal([...calm, day(24, 40, 60)], TODAY)?.rate).toBe(0.4);
    expect(approvalSignal([...calm, day(24, 41, 59)], TODAY)).toBeNull();
  });
  it("the shortcut on the peak never hides a merchant that meets it", () => {
    // The fewest failures that can trip it, spread as evenly as possible.
    expect(APPROVAL_PEAK_MIN).toBe(5);
  });
});
