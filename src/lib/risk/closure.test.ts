import { describe, expect, it } from "vitest";
import { addMonths, closingGap, closingSchedule, earliestLastDay, lastDispute, plannedKeep, releasable, stillClaimable } from ".";

const f = { futureDelivery: 80_000, claims: 10_000, negativeBalance: 1_000, reserve: 60_000 };
const d = { lastDay: "2027-02-25", lastDelivery: "2027-04-06" }; // 40 days of deliveries

describe("dates", () => {
  it("gives two calendar months of notice, except where the account ends at once or the merchant asks", () => {
    expect(earliestLastDay("risk", "2026-12-25")).toBe("2027-02-25");
    expect(earliestLastDay("disputes", "2026-12-31")).toBe("2027-02-28");
    expect(addMonths("2027-12-31", 2)).toBe("2028-02-29");
    expect([earliestLastDay("fraud", "2026-12-25"), earliestLastDay("leaving", "2026-12-25")]).toEqual(["2026-12-25", "2026-12-25"]);
  });
  it("counts disputes 120 days from the last delivery, never beyond 540 from the last sale", () => {
    expect(lastDispute(d)).toBe("2027-08-04");
    expect(lastDispute({ lastDay: "2027-01-01", lastDelivery: "2028-06-01" })).toBe("2028-06-24");
  });
});

describe("the money", () => {
  it("follows deliveries first, disputes after", () => {
    expect(stillClaimable(f, d, "2027-02-25")).toBe(91_000);
    expect(stillClaimable(f, d, "2027-03-17")).toBe(51_000); // half the deliveries made
    expect(stillClaimable(f, d, "2027-04-06")).toBe(11_000);
    expect(stillClaimable(f, d, "2027-06-05")).toBe(6_000);
    expect(stillClaimable(f, d, "2028-01-01")).toBe(1_000);
  });
  it("gives back everything but the debt, in steps that add up", () => {
    const s = closingSchedule(f, d);
    expect(s).toEqual([
      { on: "2027-04-06", release: 49_000, keep: 11_000 },
      { on: "2027-06-05", release: 5_000, keep: 6_000 },
      { on: "2027-08-04", release: 5_000, keep: 1_000 },
    ]);
    expect(s.reduce((x, r) => x + r.release, 0) + 1_000).toBe(60_000);
    // More reserve than claims: the surplus goes back on the last day of sales.
    expect(closingSchedule({ ...f, reserve: 100_000 }, d)[0]).toEqual({ on: "2027-02-25", release: 9_000, keep: 91_000 });
    expect(closingSchedule({ ...f, reserve: 0 }, d)).toEqual([{ on: "2027-08-04", release: 0, keep: 0 }]);
  });
  it("works when everything is delivered on the last day", () => {
    const s = closingSchedule({ futureDelivery: 0, claims: 300, negativeBalance: 0, reserve: 300 }, { lastDay: "2027-01-01", lastDelivery: "2027-01-01" });
    expect(s.map((x) => [x.on, x.keep])).toEqual([["2027-03-02", 150], ["2027-05-01", 0]]);
  });
  it("releases only what the plan and the open disputes allow, and never twice", () => {
    expect(plannedKeep(f, d, "2027-04-05")).toBe(60_000);
    expect(releasable(f, d, "2027-04-05", 0, 0)).toBe(0);
    expect(releasable(f, d, "2027-04-06", 0, 0)).toBe(49_000);
    expect(releasable(f, d, "2027-04-06", 0, 20_000)).toBe(39_000);
    expect(releasable(f, d, "2027-04-10", 49_000, 0)).toBe(0);
    expect(releasable(f, d, "2027-08-04", 49_000, 0)).toBe(10_000);
    expect(closingGap(f)).toBe(31_000);
  });
});
