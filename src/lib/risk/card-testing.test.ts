import { describe, expect, it } from "vitest";
import { ATTACKS, NO_LIMITS, START_LIMITS, limitTable, play, simulateAttack, stoppedShare, thief, verdictOf, type Limits } from ".";

const shop = { onlinePayments30: 900, visaShare: 0.6 };
const only = (x: Partial<Limits>): Limits => ({ ...NO_LIMITS, ...x });
const run = (attack: (typeof ATTACKS)[number], limits: Limits, size = 2_000) => simulateAttack(shop, { attack, size, hours: 3 }, limits);

describe("card-testing attack", () => {
  it("lets everything through without limits, and gives the same answer twice", () => {
    const r = run("spread", NO_LIMITS);
    expect(r.after).toEqual(r.before);
    expect(r.before).toMatchObject({ tried: 2_000, through: 2_000, customersStopped: 0 });
    expect(r.before.found).toBeGreaterThan(150);
    expect(r.before.steps.reduce((s, x) => s + x.tried, 0)).toBe(2_000);
    expect(run("spread", START_LIMITS)).toEqual(run("spread", START_LIMITS));
  });
  it("a limit per address stops one address and misses many", () => {
    // Blocked tries count too, so the address never gets a sixth chance while it keeps trying.
    expect(run("single", only({ address: 5 })).after.through).toBe(5);
    expect(stoppedShare(run("spread", only({ address: 5 })).after)).toBe(0);
  });
  it("a limit per card only helps against guessing", () => {
    expect(run("guess", only({ card: 4 })).after.through).toBe((2_000 / 50) * 4);
    expect(stoppedShare(run("spread", only({ card: 4 })).after)).toBe(0);
  });
  it("a limit per bank sees guessing on one bank, and a bought list of many banks hardly", () => {
    expect(stoppedShare(run("guess", only({ bank: 10 })).after)).toBeGreaterThan(0.95);
    expect(stoppedShare(run("spread", only({ bank: 10 })).after)).toBeLessThan(0.2);
  });
  it("no single limit stops all three attacks, all four together do", () => {
    for (const row of limitTable(shop, 2_000, 3, START_LIMITS)) expect(ATTACKS.every((a) => verdictOf(row.stopped[a]) === "stopped")).toBe(false);
    for (const a of ATTACKS) expect(stoppedShare(run(a, START_LIMITS).after)).toBeGreaterThan(0.85);
  });
  it("counts the customers a strict limit turns away in a normal month", () => {
    const strict = run("spread", only({ card: 1 })).month;
    expect(strict.customersStopped).toBeGreaterThan(60); // everyone who mistyped once
    expect(run("spread", only({ card: 6 })).month.customersStopped).toBe(0);
    expect(strict.customers).toBe(900);
  });
  it("charges Mastercard's retry fee only after more than ten declines on one card", () => {
    const fee = (limits: Limits, visaShare = 0) => play(thief({ attack: "guess", size: 50, hours: 1 }, { ...shop, visaShare }), limits, 1);
    const all = fee(NO_LIMITS);
    // The first eleven declines are free of it; every later try costs 0.55.
    expect(all.retryFees).toBeCloseTo((50 - 11) * 0.55, 0);
    expect(fee(only({ card: 10 })).retryFees).toBe(0);
    expect(fee(NO_LIMITS, 1).retryFees).toBe(0);
  });
  it("measures the thief's share of Visa tries", () => {
    const r = run("spread", START_LIMITS);
    expect(r.visaShare.before).toBeGreaterThan(0.6);
    expect(r.visaShare.after).toBeLessThan(r.visaShare.before);
  });
});
