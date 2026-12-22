// @vitest-environment node
import { describe, expect, it } from "vitest";
import { generate, metricsAt } from "../../scripts/seed/generate";
import { computeExposure } from "@/lib/risk";

const seed = generate("2026-12-22");
const fjordIndex = seed.merchants.findIndex((m) => m.key === "fjord");

function fjordExposure(asOf: number) {
  const m = metricsAt(fjordIndex, seed.daily, seed.disputes, asOf);
  const reserve = seed.reserves.find((r) => r.merchant === fjordIndex)?.balance ?? 0;
  const band = seed.scores.find((s) => s.merchant === fjordIndex)?.band ?? "A";
  return computeExposure({
    avgDailyOnlineSales30: m.onlineSales30 / 30,
    shareDeliveredLater: m.shareLater,
    avgDaysToDelivery: m.daysToDelivery,
    cardSales90: m.cardSales90,
    disputeValue90: m.disputeValue90,
    winRate: 0,
    sales30: m.sales30,
    refunds30: m.refunds30,
    negativeBalance: seed.merchants[fjordIndex]?.negativeBalance ?? 0,
    reserveHeld: reserve,
    band,
  });
}

describe("seed data", () => {
  it("is repeatable: the same seed gives the same rows", () => {
    const again = generate("2026-12-22");
    expect(again.daily.length).toBe(seed.daily.length);
    expect(again.disputes.map((d) => d.amount).slice(0, 50)).toEqual(seed.disputes.map((d) => d.amount).slice(0, 50));
    expect(again.merchants.map((m) => m.name)).toEqual(seed.merchants.map((m) => m.name));
  });
  it("has 150 merchants, about a third of them sole traders, in six countries", () => {
    expect(seed.merchants).toHaveLength(150);
    const sole = seed.merchants.filter((m) => m.legalForm === "sole_trader").length;
    expect(sole).toBeGreaterThanOrEqual(40);
    expect(sole).toBeLessThanOrEqual(60);
    expect(new Set(seed.merchants.map((m) => m.country))).toEqual(new Set(["FR", "BE", "IE", "NL", "PL", "PT"]));
    expect(new Set(seed.merchants.map((m) => m.name)).size).toBe(150);
  });
  it("has about 600 disputes", () => {
    expect(seed.disputes.length).toBeGreaterThanOrEqual(540);
    expect(seed.disputes.length).toBeLessThanOrEqual(700);
  });
  it("dispute ratios: most 0.1%-0.6%, eight 0.65%-1.4%, two above 1.5%", () => {
    const ratios = seed.merchants
      .map((m, i) => ({ m, x: metricsAt(i, seed.daily, seed.disputes, 0) }))
      .filter(({ m }) => m.status === "active")
      .map(({ x }) => (x.onlineCount12m > 0 ? x.disputes12m / x.onlineCount12m : 0));
    const between = (lo: number, hi: number) => ratios.filter((r) => r >= lo && r < hi).length;
    expect(between(0.001, 0.006)).toBeGreaterThan(ratios.length * 0.75);
    expect(between(0.0065, 0.014)).toBe(8);
    expect(between(0.015, 1)).toBe(2);
    expect(between(0.006, 0.0065) + between(0.014, 0.015)).toBe(0);
  });
  it("Acceptance 1 on the seed rows: Fjord Getaways 108,000 exposure, 96,000 uncovered, 9,600 expected loss", () => {
    const e = fjordExposure(0);
    expect(e.futureDelivery).toBeCloseTo(108000, 2);
    expect(e.expectedChargebacks).toBe(0);
    expect(e.refund).toBe(0);
    expect(e.negativeBalance).toBe(0);
    expect(e.reserveHeld).toBe(12000);
    expect(e.uncovered).toBeCloseTo(96000, 2);
    expect(e.pd).toBe(0.1);
    expect(e.expectedLoss).toBeCloseTo(9600, 2);
  });
  it("Acceptance 2 on the seed rows: target 54,000 today; 43,200 as the 11-day-old snapshot saw it", () => {
    expect(fjordExposure(0).targetReserve).toBeCloseTo(54000, 2);
    expect(fjordExposure(-11).targetReserve).toBeCloseTo(43200, 2);
    const draft = seed.decisions.find((d) => d.merchant === fjordIndex && d.status === "Draft");
    expect(draft?.snapshotOff).toBe(-11);
    expect(draft?.proposal).toEqual({ type: "fixed", amount: 43200 });
    expect(seed.drafts[0]?.snapshot["avgDailyOnlineSales30"]).toBe(3200);
  });
  it("has 15 past decisions, approved, returned and rejected, and none checked by its maker", () => {
    const past = seed.decisions.filter((d) => ["Approved", "Returned", "Rejected"].includes(d.status));
    expect(past).toHaveLength(15);
    expect(new Set(past.map((d) => d.status))).toEqual(new Set(["Approved", "Returned", "Rejected"]));
    expect(past.every((d) => d.checker && d.checker.key !== d.maker.key && d.reviewReason)).toBe(true);
    for (const d of past) expect(seed.audit.filter((a) => a.entityRef === `DEC-${String(d.n).padStart(4, "0")}`).length).toBeGreaterThanOrEqual(3);
  });
  it("the six story merchants are present", () => {
    const names = seed.merchants.filter((m) => m.story).map((m) => m.name);
    expect(names).toEqual(["Fjord Getaways", "Lumen Festival Tickets", "Atelier Brisson", "PulseGear", "Kinoa Box", "Café Mirabelle"]);
  });
});
