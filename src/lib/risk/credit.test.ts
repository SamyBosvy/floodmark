import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, accountsProblem, assessCredit, creditAuthority, needsCredit, quorate, standardReserve, type CreditAccounts } from ".";

const today = "2026-12-25";
const good: CreditAccounts = { yearEnd: "2025-12-31", basis: "audited", revenue: 1_000_000, netProfit: 80_000, cash: 120_000, currentAssets: 300_000, currentLiabilities: 180_000, equity: 500_000 };
const run = (over: Partial<CreditAccounts> = {}, i = {}) => assessCredit({ ...good, ...over }, { uncovered: 100_000, cardSalesYear: 800_000, today, ...i });
const level = (r: ReturnType<typeof run>, key: string) => r.checks.find((c) => c.key === key)!;

describe("reading the accounts", () => {
  it("compares the merchant's own money with what it would have to pay back", () => {
    const r = run();
    expect(r).toMatchObject({ grade: "strong", flags: [] });
    expect(level(r, "cash")).toEqual({ key: "cash", value: 1.2, level: "safe" });
    expect(level(run({ cash: 50_000 }), "cash").level).toBe("watch");
    expect(level(run({ cash: 49_999 }), "cash").level).toBe("act");
    expect(level(run({}, { uncovered: 0 }), "cash")).toEqual({ key: "cash", value: null, level: "safe" });
    expect(level(run({ equity: 100_000 }), "equity")).toMatchObject({ value: 1, level: "watch" });
    expect(level(run({ equity: -5_000 }), "equity")).toEqual({ key: "equity", value: null, level: "act" });
  });
  it("counts the months a loss-making merchant can last", () => {
    expect(level(run(), "runway")).toMatchObject({ value: null, level: "safe" });
    expect(level(run({ netProfit: -240_000 }), "runway")).toMatchObject({ value: 6, level: "watch" });
    expect(run({ netProfit: -480_000 }).grade).toBe("weak"); // short runway and a loss
  });
  it("does not call figures strong that nobody can rely on", () => {
    expect(run({ basis: "management" })).toMatchObject({ grade: "fair", flags: ["unchecked"] });
    expect(run({ yearEnd: "2025-06-24" }).flags).toEqual(["old"]);
    expect(run({ yearEnd: "2025-06-25" }).flags).toEqual([]);
    expect(run({}, { cardSalesYear: 1_100_001 })).toMatchObject({ grade: "fair", flags: ["mismatch"] });
  });
  it("refuses figures that cannot be right", () => {
    expect(accountsProblem(good, today)).toBeNull();
    expect(accountsProblem({ ...good, revenue: 0 }, today)).toBe("missing");
    expect(accountsProblem({ ...good, cash: Number.NaN }, today)).toBe("missing");
    expect(accountsProblem({ ...good, cash: 300_001 }, today)).toBe("cash");
    expect(accountsProblem({ ...good, yearEnd: "2026-12-26" }, today)).toBe("date");
  });
});

it("turns the result into terms, never below what is held", () => {
  const i = { band: "C" as const, ead: 100_000, reserveHeld: 10_000 };
  const c = DEFAULT_THRESHOLDS.coverage;
  expect([standardReserve("strong", i, c), standardReserve("fair", i, c), standardReserve("weak", i, c)]).toEqual([25_000, 50_000, 100_000]);
  expect(standardReserve("strong", { ...i, reserveHeld: 40_000 }, c)).toBe(40_000);
});

it("says who needs a review, who decides, and when the committee can", () => {
  expect([needsCredit("C", 49_999), needsCredit("C", 50_000), needsCredit("D", 10_000), needsCredit("D", 9_999)]).toEqual([false, true, true, false]);
  expect([creditAuthority(99_999), creditAuthority(100_000)]).toEqual(["lead", "committee"]);
  expect([quorate(["risk", "finance", "compliance"]), quorate(["risk", "risk", "finance"]), quorate(["finance", "compliance", "commercial"])]).toEqual([true, false, false]);
});
