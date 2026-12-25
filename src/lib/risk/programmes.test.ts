import { describe, expect, it } from "vitest";
import { contributions, merchantsToFix, monthFine, totalFines } from ".";

const rows = [{ id: "bad", events: 9, payments: 100 }, { id: "big", events: 4, payments: 800 }, { id: "good", events: 0, payments: 100 }, { id: "asleep", events: 0, payments: 0 }];

describe("who lifts the portfolio", () => {
  it("compares the ratio with and without each merchant", () => {
    const c = contributions(rows);
    expect(c).toMatchObject({ ratio: 0.013, events: 13, payments: 1_000 });
    expect(c.rows.map((r) => r.id)).toEqual(["bad", "good", "big"]);
    expect(c.rows[0]).toMatchObject({ own: 0.09, without: 4 / 900 });
    // Many disputes, but few for its size: without it the portfolio would look worse.
    expect(c.rows[2]!.push).toBeLessThan(0);
  });
  it("counts the merchants to fix before a line is out of reach", () => {
    expect(merchantsToFix(rows, 0.02)).toBe(0);
    expect(merchantsToFix(rows, 0.005)).toBe(1);
    expect(merchantsToFix(rows, 0.004)).toBe(2);
    expect(merchantsToFix(rows, 0)).toBeNull();
    expect(contributions([]).ratio).toBe(0);
  });
});

describe("Mastercard's fines", () => {
  it("start in the second month and climb", () => {
    expect([1, 2, 3, 4, 6, 7, 11, 12, 18, 19, 40].map((m) => monthFine(m, "ecm", 150))).toEqual([0, 1_000, 1_000, 5_000, 5_000, 25_000, 25_000, 50_000, 50_000, 100_000, 100_000]);
    expect([1, 2, 3, 4, 7, 12, 19].map((m) => monthFine(m, "high", 300))).toEqual([0, 1_000, 2_000, 10_000, 50_000, 100_000, 200_000]);
  });
  it("add five per chargeback above 300 from the fourth month, in the higher tier only", () => {
    expect(monthFine(3, "high", 500)).toBe(2_000);
    expect(monthFine(4, "high", 500)).toBe(11_000);
    expect(monthFine(4, "ecm", 500)).toBe(5_000);
  });
  it("add up", () => {
    expect(totalFines(6, "ecm", 120)).toBe(17_000);
    expect(totalFines(0, "ecm", 120)).toBe(0);
  });
});
