import { describe, expect, it } from "vitest";
import {
  DEFAULT_THRESHOLDS,
  analyseDraft,
  bandForTotal,
  cardTestingAlert,
  checkDecision,
  checkEvidence,
  computeExposure,
  expectedChargebacks,
  fraudBasisPoints,
  futureDeliveryExposure,
  lgd,
  monitorRow,
  monthEndProjection,
  northwindLevel,
  overMastercardLimit,
  overVisaMerchantLimit,
  analyseDraft as analyse,
  buildCheckpoints,
  factsFromSnapshot,
  figuresChanged,
  figuresIn,
  SOURCE_FIELDS,
  proposalEffect,
  reserveOnDay,
  refundExposure,
  replyAdvice,
  runDrill,
  runGroupDrill,
  releaseSchedule,
  preventionOutcome,
  scorePoints,
  startingReserve,
  smallestChangeToLowerBand,
  targetReserve,
  thresholdsFromSettings,
  totalPoints,
  visaRatio,
  winRateByReason,
  type ExposureInputs,
} from "./index";

/** Fjord Getaways at baseline: online sales EUR 4,000 a day, 60% delivered later, 45 days ahead, reserve EUR 12,000, band D. */
const FJORD: ExposureInputs = {
  avgDailyOnlineSales30: 4000,
  shareDeliveredLater: 0.6,
  avgDaysToDelivery: 45,
  cardSales90: 240000,
  disputeValue90: 0,
  winRate: 0,
  sales30: 120000,
  refunds30: 0,
  negativeBalance: 0,
  reserveHeld: 12000,
  band: "D",
};
/** The same merchant as the 11-day-old snapshot saw it: EUR 3,200 a day. */
const FJORD_STALE: ExposureInputs = { ...FJORD, avgDailyOnlineSales30: 3200 };

describe("Acceptance 1: Fjord Getaways exposure", () => {
  const r = computeExposure(FJORD);
  it("4,000 x 60% x 45 days = 108,000 exposure", () => {
    expect(r.futureDelivery).toBeCloseTo(108000, 6);
    expect(r.expectedChargebacks).toBe(0);
    expect(r.refund).toBe(0);
    expect(r.negativeBalance).toBe(0);
    expect(r.ead).toBeCloseTo(108000, 6);
  });
  it("reserve 12,000 leaves 96,000 uncovered", () => {
    expect(r.reserveHeld).toBe(12000);
    expect(r.uncovered).toBeCloseTo(96000, 6);
  });
  it("at PD 10% the expected loss is 9,600", () => {
    expect(r.pd).toBe(0.1);
    expect(r.expectedLoss).toBeCloseTo(9600, 6);
  });
});

describe("Acceptance 2: Fjord Getaways target reserve and the stale draft", () => {
  it("band D target reserve is 54,000 on current data", () => {
    expect(computeExposure(FJORD).targetReserve).toBeCloseTo(54000, 6);
  });
  it("the 11-day-old draft gives 43,200", () => {
    expect(computeExposure(FJORD_STALE).targetReserve).toBeCloseTo(43200, 6);
  });
  it("submission built on an 11-day-old snapshot is refused", () => {
    const blocks = checkDecision({
      phase: "submit",
      snapshotDate: "2026-12-11",
      today: "2026-12-22",
      makerId: "analyst",
      isSoleTrader: false,
      humanReason: "Raise the reserve to the band D target.",
    });
    expect(blocks.map((b) => b.code)).toContain("stale_snapshot");
    expect(blocks.find((b) => b.code === "stale_snapshot")?.detail).toEqual({ age: 11, max: 7 });
  });
  it("the same proposal on a 7-day-old snapshot is allowed", () => {
    expect(
      checkDecision({
        phase: "submit",
        snapshotDate: "2026-12-15",
        today: "2026-12-22",
        makerId: "analyst",
        isSoleTrader: false,
        humanReason: "Raise the reserve to the band D target.",
      }),
    ).toEqual([]);
  });
});

describe("Acceptance 7: small merchant, 40 events at 2%", () => {
  const events = 40;
  const ratio = visaRatio(10, 30, 2000);
  it("ratio is 2%", () => expect(ratio).toBeCloseTo(0.02, 10));
  it('is not "over Visa\'s limit"', () => expect(overVisaMerchantLimit(events, ratio)).toBe(false));
  it("does trigger Northwind's own warning", () => expect(northwindLevel(ratio, events)).toBe("act"));
  it("the monitor row says the same", () => {
    const row = monitorRow({
      visaFraudReports: 10,
      visaDisputes: 30,
      visaPaymentsThisMonth: 2000,
      mcChargebacksThisMonth: 0,
      mcTransactionsLastMonth: 2500,
      daysElapsed: 20,
      daysInMonth: 30,
    });
    expect(row.visaOverLimit).toBe(false);
    expect(row.northwind).toBe("act");
    expect(row.visaProjectedEvents).toBeCloseTo(60, 6);
  });
});

describe("formulas", () => {
  it("future-delivery exposure never goes negative", () => {
    expect(futureDeliveryExposure(-5, 0.5, 10)).toBe(0);
  });
  it("expected chargebacks = sales x rate x (1 - win rate)", () => {
    expect(expectedChargebacks(100000, 0.01, 0.4)).toBeCloseTo(600, 6);
  });
  it("refund exposure = 30-day sales x refund rate", () => {
    expect(refundExposure(50000, 0.03)).toBeCloseTo(1500, 6);
  });
  it("LGD is never below 10%", () => {
    expect(lgd(0, 50000)).toBe(0.1);
    expect(lgd(1000, 50000)).toBe(0.1);
    expect(lgd(25000, 50000)).toBe(0.5);
    expect(lgd(0, 0)).toBe(0.1);
  });
  it("a fully covered merchant still carries the floor loss", () => {
    const r = computeExposure({ ...FJORD, reserveHeld: 200000 });
    expect(r.uncovered).toBe(0);
    expect(r.expectedLoss).toBeCloseTo(0.1 * 0.1 * 108000, 6);
  });
  it("target reserve by band", () => {
    expect(targetReserve(100000, DEFAULT_THRESHOLDS.coverage.A)).toBe(0);
    expect(targetReserve(100000, DEFAULT_THRESHOLDS.coverage.B)).toBeCloseTo(10000, 6);
    expect(targetReserve(100000, DEFAULT_THRESHOLDS.coverage.C)).toBe(25000);
    expect(targetReserve(100000, DEFAULT_THRESHOLDS.coverage.E)).toBe(80000);
  });
  it("fraud basis points", () => {
    expect(fraudBasisPoints(900, 1000000)).toBeCloseTo(9, 6);
    expect(fraudBasisPoints(900, 0)).toBe(0);
  });
  it("month-end projection", () => {
    expect(monthEndProjection(12, 10, 30)).toBeCloseTo(36, 6);
    expect(monthEndProjection(12, 0, 30)).toBeNull();
  });
  it("settings override the defaults", () => {
    const t = thresholdsFromSettings([
      { key: "coverage_d", value: 0.6 },
      { key: "unknown", value: 5 },
    ]);
    expect(t.coverage.D).toBe(0.6);
    expect(t.coverage.E).toBe(0.8);
    expect(computeExposure(FJORD, t).targetReserve).toBeCloseTo(64800, 6);
  });
});

describe("scheme limits", () => {
  it("Visa needs both 1,500 events and 1.5%", () => {
    expect(overVisaMerchantLimit(1500, 0.015)).toBe(true);
    expect(overVisaMerchantLimit(1499, 0.05)).toBe(false);
    expect(overVisaMerchantLimit(5000, 0.0149)).toBe(false);
  });
  it("Mastercard needs both 100 chargebacks and 1.5%", () => {
    expect(overMastercardLimit(100, 0.015)).toBe(true);
    expect(overMastercardLimit(99, 0.03)).toBe(false);
    expect(overMastercardLimit(300, 0.01)).toBe(false);
  });
  it("Northwind warnings: watch at 0.65%, act at 0.9%", () => {
    expect(northwindLevel(0.0064)).toBe("safe");
    expect(northwindLevel(0.0065)).toBe("watch");
    expect(northwindLevel(0.009)).toBe("act");
    expect(northwindLevel(0.04, 1)).toBe("safe");
    expect(northwindLevel(0.04, 3)).toBe("act");
  });
  it("card-testing alert above five times the 30-day average", () => {
    expect(cardTestingAlert(260, 50)).toBe(true);
    expect(cardTestingAlert(250, 50)).toBe(false);
    expect(cardTestingAlert(6, 1)).toBe(false);
  });
});

describe("score", () => {
  const fjord = scorePoints({
    monthsAsCustomer: 2,
    sector: "travel",
    disputeRatio30: 0,
    disputeRatioPrior60: 0,
    refundRate30: 0,
    salesSpikeRatio: 1.34,
    negativeBalanceDays90: 6,
    avgDaysToDelivery: 45,
    kycTier: "High",
  });
  it("Fjord Getaways scores 100 points, band D", () => {
    expect(totalPoints(fjord)).toBe(100);
    expect(bandForTotal(totalPoints(fjord))).toBe("D");
  });
  it("band edges", () => {
    expect(bandForTotal(32)).toBe("A");
    expect(bandForTotal(33)).toBe("B");
    expect(bandForTotal(64)).toBe("B");
    expect(bandForTotal(65)).toBe("C");
    expect(bandForTotal(96)).toBe("C");
    expect(bandForTotal(97)).toBe("D");
    expect(bandForTotal(128)).toBe("D");
    expect(bandForTotal(129)).toBe("E");
  });
  it("smallest change to move down a band removes at least the points needed", () => {
    const move = smallestChangeToLowerBand(fjord);
    expect(move).not.toBeNull();
    expect(move?.toBand).toBe("C");
    expect(move?.pointsNeeded).toBe(4);
    const cut = move?.changes.reduce((s, c) => s + (c.from - c.to), 0) ?? 0;
    expect(cut).toBeGreaterThanOrEqual(4);
    expect(move?.changes).toEqual([{ factor: "delivery_days", from: 20, to: 16 }]);
    expect(move?.actionable).toBe(true);
  });
  it("band A has nowhere lower to go", () => {
    const low = scorePoints({
      monthsAsCustomer: 60,
      sector: "restaurants",
      disputeRatio30: 0,
      disputeRatioPrior60: 0,
      refundRate30: 0.01,
      salesSpikeRatio: 1,
      negativeBalanceDays90: 0,
      avgDaysToDelivery: 0,
      kycTier: "Low",
    });
    expect(bandForTotal(totalPoints(low))).toBe("A");
    expect(smallestChangeToLowerBand(low)).toBeNull();
  });
});

describe("dispute evidence", () => {
  it('"not received" needs a delivery record dated after the payment', () => {
    expect(checkEvidence("not_received", [], "2026-11-01").canReply).toBe(false);
    const early = checkEvidence("not_received", [{ type: "delivery_record", date: "2026-10-30" }], "2026-11-01");
    expect(early.canReply).toBe(false);
    expect(early.datedBeforePayment).toEqual(["delivery_record"]);
    expect(checkEvidence("not_received", [{ type: "delivery_record", date: "2026-11-04" }], "2026-11-01").canReply).toBe(true);
  });
  it("the advice weighs what a reply brings back against what it costs", () => {
    const c = checkEvidence("cancelled_subscription", [{ type: "terms_accepted", date: "2026-01-01" }], "2026-11-01");
    expect(c.missing).toEqual(["cancellation_log"]);
    const full = checkEvidence("cancelled_subscription", [{ type: "terms_accepted", date: "2026-01-01" }, { type: "cancellation_log", date: "2026-11-02" }], "2026-11-01");
    // 100 at a 50% win rate brings back 50, for 15 of work. Worth it above 30.
    expect(replyAdvice({ amount: 100, check: full, winRate: 0.5, daysLeft: 3 })).toEqual({ action: "reply", why: "worth_it", recovery: 50, breakEven: 30 });
    expect(replyAdvice({ amount: 100, check: c, winRate: 0.5, daysLeft: 3 })).toMatchObject({ action: "get_evidence", why: "evidence_missing" });
    expect(replyAdvice({ amount: 30, check: full, winRate: 0.5, daysLeft: 3 })).toMatchObject({ action: "accept_loss", why: "too_small" });
    expect(replyAdvice({ amount: 100, check: full, winRate: 0.5, daysLeft: -1 })).toMatchObject({ action: "accept_loss", why: "too_late" });
    expect(replyAdvice({ amount: 100, check: full, winRate: null, daysLeft: 3 })).toMatchObject({ why: "too_small", breakEven: null });
    const early = checkEvidence("not_received", [{ type: "delivery_record", date: "2026-10-30" }], "2026-11-01");
    expect(replyAdvice({ amount: 100, check: early, winRate: 0.5, daysLeft: 3 })).toMatchObject({ action: "get_evidence", why: "evidence_misdated" });
  });
  it("a large fraud dispute is worth a reply even at a low win rate", () => {
    const c = checkEvidence("fraud", [{ type: "authentication_record", date: "2026-11-01" }], "2026-11-01");
    expect(replyAdvice({ amount: 600, check: c, winRate: 0.18, daysLeft: 3 }).action).toBe("reply");
    expect(replyAdvice({ amount: 40, check: c, winRate: 0.18, daysLeft: 3 }).action).toBe("accept_loss");
  });
  it("win rate by reason", () => {
    const w = winRateByReason([
      { reason: "fraud", outcome: "won" },
      { reason: "fraud", outcome: "lost" },
      { reason: "fraud", outcome: "lost" },
      { reason: "duplicate", outcome: null },
    ]);
    expect(w.fraud.rate).toBeCloseTo(1 / 3, 6);
    expect(w.duplicate.rate).toBeNull();
  });
});

describe("AI draft citations", () => {
  const ids = new Set(["EV-0142", "EV-0143"]);
  const fields = new Set(["merchants.kyc_tier", "exposure.uncovered"]);
  it("every sentence needs an evidence ID or a source field", () => {
    const a = analyseDraft(
      "Uncovered exposure is EUR 96,000 [field:exposure.uncovered]. The merchant delivered late [EV-0142].\nThe merchant seems unreliable.\nMissing: proof of delivery for order 88.",
      ids,
      fields,
    );
    expect(a.sentences).toHaveLength(4);
    expect(a.uncited).toBe(1);
    expect(a.ok).toBe(false);
    expect(a.sentences[2]?.ok).toBe(false);
    expect(a.sentences[3]?.isMissingNote).toBe(true);
    expect(a.sentences[3]?.ok).toBe(true);
  });
  it("an ID from another merchant is refused", () => {
    const a = analyseDraft("The parcel was signed for [EV-0999].", ids, fields);
    expect(a.unknown).toEqual(["EV-0999"]);
    expect(a.ok).toBe(false);
  });
});

describe("decision blocks", () => {
  const base = {
    snapshotDate: "2026-12-20",
    today: "2026-12-22",
    makerId: "u1",
    isSoleTrader: false,
    humanReason: "Exposure is far above the reserve held.",
  };
  it("maker and checker cannot be the same person", () => {
    const blocks = checkDecision({ ...base, phase: "approve", checkerId: "u1", reviewReason: "Agreed." });
    expect(blocks.map((b) => b.code)).toEqual(["same_person"]);
  });
  it("a different checker with a reason passes", () => {
    expect(checkDecision({ ...base, phase: "approve", checkerId: "u2", reviewReason: "Agreed." })).toEqual([]);
  });
  it("a sole trader needs a human reason", () => {
    const blocks = checkDecision({ ...base, phase: "submit", isSoleTrader: true, humanReason: "" });
    expect(blocks.map((b) => b.code)).toEqual(["sole_trader_no_reason"]);
  });
  it("an AI draft with an uncited sentence blocks", () => {
    const blocks = checkDecision({
      ...base,
      phase: "submit",
      draftText: "The reserve is too low.",
      validEvidenceIds: new Set<string>(),
      validFields: new Set<string>(),
    });
    expect(blocks.map((b) => b.code)).toEqual(["uncited_sentence"]);
  });
  it("approval of a stale proposal is refused too", () => {
    const blocks = checkDecision({
      ...base,
      snapshotDate: "2026-12-11",
      phase: "approve",
      checkerId: "u2",
      reviewReason: "Agreed.",
    });
    expect(blocks.map((b) => b.code)).toEqual(["stale_snapshot"]);
  });
});

describe("reserve calculator and drill", () => {
  const payout = { avgDailyCardSales30: 4000, avgDailyRefunds30: 0 };
  it("a fixed reserve at the target halves the uncovered amount", () => {
    const e = proposalEffect(FJORD, payout, { kind: "fixed", amount: 54000 });
    expect(e.before.uncovered).toBeCloseTo(96000, 6);
    expect(e.after.uncovered).toBeCloseTo(54000, 6);
    expect(e.after.expectedLoss).toBeCloseTo(5400, 6);
    expect(e.oneOffHeld).toBe(42000);
  });
  it("a rolling 10% reserve held 90 days reaches 36,000 and trims the daily payout", () => {
    const e = proposalEffect(FJORD, payout, { kind: "rolling", percentage: 0.1, daysHeld: 90 });
    expect(e.reserveAfter).toBeCloseTo(36000, 6);
    expect(e.dailyPayoutBefore).toBe(4000);
    expect(e.dailyPayoutAfter).toBeCloseTo(3600, 6);
  });
  it("a reserve builds up day by day instead of being full on approval day", () => {
    const e = proposalEffect({ ...FJORD, reserveHeld: 30000 }, { avgDailyCardSales30: 7000, avgDailyRefunds30: 0 }, { kind: "rolling", percentage: 0.25, daysHeld: 30 });
    expect(e.reserveAfter).toBeCloseTo(52500, 6);
    expect(reserveOnDay(e, 0)).toBe(30000);
    expect(reserveOnDay(e, 24)).toBeCloseTo(48000, 6);
    expect(reserveOnDay(e, 30)).toBeCloseTo(52500, 6);
    expect(reserveOnDay(e, 90)).toBeCloseTo(52500, 6);
    expect(buildCheckpoints(30)).toEqual([0, 8, 15, 23, 30]);
    const fixed = proposalEffect(FJORD, payout, { kind: "fixed", amount: 54000 });
    expect(fixed.buildDays).toBe(11);
    expect(reserveOnDay(fixed, 0)).toBe(12000);
    expect(proposalEffect(FJORD, payout, { kind: "limit", monthlySalesLimit: 60000 }).buildDays).toBe(0);
    const noPayouts = proposalEffect(FJORD, { avgDailyCardSales30: 0, avgDailyRefunds30: 0 }, { kind: "fixed", amount: 54000 });
    expect(reserveOnDay(noPayouts, 365)).toBe(12000);
  });
  it("a new payout delay replaces the old one instead of adding to it", () => {
    const first = proposalEffect(FJORD, payout, { kind: "payout_delay", days: 7 });
    expect(first.reserveAfter).toBeCloseTo(40000, 6);
    const inPlace = { ...FJORD, reserveHeld: first.reserveAfter };
    const same = proposalEffect(inPlace, { ...payout, payoutDelayDays: 7 }, { kind: "payout_delay", days: 7 });
    expect(same.reserveAfter).toBeCloseTo(40000, 6);
    expect(same.oneOffHeld).toBe(0);
    expect(proposalEffect(inPlace, { ...payout, payoutDelayDays: 7 }, { kind: "payout_delay", days: 10 }).reserveAfter).toBeCloseTo(52000, 6);
    expect(proposalEffect(inPlace, { ...payout, payoutDelayDays: 7 }, { kind: "payout_delay", days: 3 }).reserveAfter).toBeCloseTo(24000, 6);
  });
  it("a monthly limit caps the future-delivery exposure", () => {
    const e = proposalEffect(FJORD, payout, { kind: "limit", monthlySalesLimit: 60000 });
    expect(e.after.futureDelivery).toBeCloseTo(54000, 6);
  });
  it("the drill at baseline matches the exposure, and the slider moves the line", () => {
    const d = runDrill({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000 }, "fails_today");
    expect(d.northwindPays).toBeCloseTo(96000, 6);
    expect(d.reserveCovers).toBe(12000);
    expect(d.waiting.reduce((s, b) => s + b.value, 0)).toBeCloseTo(108000, 6);
    const moved = runDrill({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000 }, "fails_today", 54000);
    expect(moved.northwindPays).toBeCloseTo(54000, 6);
  });
  it("says what each decision still leaves uncovered", () => {
    const d = runDrill({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000 }, "fails_today");
    expect(d.preventions).toEqual([
      { kind: "full_reserve", amount: 108000, uncoveredAfter: 0 },
      { kind: "payout_delay", days: 24, uncoveredAfter: 0 },
      { kind: "limit", monthlySalesLimit: 13300, uncoveredAfter: 0 },
      { kind: "band_reserve", amount: 54000, uncoveredAfter: 54000 },
    ]);
  });
  it("never suggests a reserve of zero, or a band target that is already held", () => {
    const small = { ...FJORD, avgDailyOnlineSales30: 0, sales30: 9000, refunds30: 155, reserveHeld: 0, band: "A" as const, avgOnlineTicket: 0, avgDailyPayout: 300 };
    expect(runDrill(small, "fails_today").preventions).toEqual([
      { kind: "full_reserve", amount: 200, uncoveredAfter: 0 },
      { kind: "payout_delay", days: 1, uncoveredAfter: 0 },
    ]);
    const held = runDrill({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000 }, "fails_today", 54000);
    expect(held.preventions.some((x) => x.kind === "band_reserve")).toBe(false);
  });
  it("offers a sales limit only when it closes the gap, and reports a delay that is too short", () => {
    const refunds = { ...FJORD, refunds30: 15000, avgOnlineTicket: 800, avgDailyPayout: 500 };
    const d = runDrill(refunds, "fails_today");
    expect(d.preventions.some((x) => x.kind === "limit")).toBe(false);
    expect(d.preventions.find((x) => x.kind === "payout_delay")).toEqual({ kind: "payout_delay", days: 60, uncoveredAfter: 81000 });
  });
  it("deliveries stopping for 30 days raises the exposure", () => {
    const d = runDrill({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000 }, "deliveries_stop");
    expect(d.exposure.ead).toBeCloseTo(4000 * 0.6 * 75, 6);
  });
});

 it("a fresh proposal cannot refresh an old attached AI draft", () => {
   const blocks = checkDecision({phase:"submit",snapshotDate:"2026-12-22",today:"2026-12-22",makerId:"a",isSoleTrader:false,humanReason:"Check current sales",draftText:"Sales are 3200 [field:daily_totals.online_sales_30d].",draftSnapshotDate:"2026-12-11",validFields:new Set(["daily_totals.online_sales_30d"])});
   expect(blocks.map(b=>b.code)).toContain("stale_snapshot");
 });

it("a citation on the next sentence cannot cover an uncited first sentence", () => {
 expect(analyseDraft("The merchant is dangerous. [EV-0142] sales fell.",new Set(["EV-0142"]),new Set()).uncited).toBe(1);
 expect(analyseDraft("Delivered [EV-0142]. another claim with no evidence.",new Set(["EV-0142"]),new Set()).uncited).toBe(1);
});

it("the calculator never starts below the reserve already held", () => {
  expect(startingReserve({ targetReserve: 128257, reserveHeld: 30000 })).toBe(128300);
  expect(startingReserve({ targetReserve: 20000, reserveHeld: 30000 })).toBe(30000);
});

describe("figures in an AI draft", () => {
  const snapshot = { avgDailyOnlineSales30: 3200, shareDeliveredLater: 0.6, avgDaysToDelivery: 45, reserveHeld: 12000, band: "D", ead: 86400, targetReserve: 43200 };
  const src = { facts: factsFromSnapshot(snapshot), evidence: new Map([["EV-0001", "Sales feed snapshot: online sales averaged €3,200 a day over the 30 days to the snapshot date."]]) };
  const check = (text: string) => analyse(text, new Set(["EV-0001"]), new Set(SOURCE_FIELDS), src);

  it("reads amounts, percentages and days in English and French", () => {
    const read = (s: string) => figuresIn(s).map((x) => [x.kind, x.value]);
    expect(read("EUR 86,400 and €1,234.50, 60% within 45 days, over the last 30 days")).toEqual([["eur", 86400], ["eur", 1234.5], ["pct", 60], ["days", 45]]);
    expect(read("86 400 € et 43\u202f200 €, soit 12,5 % sur 45 jours")).toEqual([["eur", 86400], ["eur", 43200], ["pct", 12.5], ["days", 45]]);
    expect(read("€86.4k and [field:exposure.total]")).toEqual([["eur", 86400]]);
  });
  it("accepts the figures the sources held when the draft was written", () => {
    expect(check("Online sales averaged €3,200 a day over 30 days [EV-0001]. Future-delivery exposure is €86,400 [field:exposure.future_delivery]. In band D the coverage target is 50% [field:score_results.band]. A reserve of €43,200 would meet it [field:exposure.target_reserve].").ok).toBe(true);
  });
  it("refuses a true citation next to a wrong or borrowed figure", () => {
    expect(check("Future-delivery exposure is €68,400 [field:exposure.future_delivery].").wrongFigures).toEqual(["€68,400"]);
    expect(check("The reserve held is €86,400 [field:reserves.balance].").ok).toBe(false);
    expect(check("Online sales averaged €4,000 a day [EV-0001].").wrongFigures).toEqual(["€4,000"]);
  });
  it("says nothing about a source that was not recorded", () => {
    expect(check("The expected loss is €9,600 [field:exposure.expected_loss].").ok).toBe(true);
  });
  it("lists what has moved since", () => {
    const now = factsFromSnapshot({ ...snapshot, avgDailyOnlineSales30: 4000, ead: 108000, targetReserve: 54000 });
    expect(figuresChanged(["exposure.future_delivery", "reserves.balance"], src.facts, now)).toEqual([{ field: "exposure.future_delivery", kind: "eur", then: 86400, now: 108000 }]);
  });
});

describe("Portfolio drill: several merchants fail at once", () => {
  const drill = (x: Partial<ExposureInputs>) => ({ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: 4000, ...x });
  // Fjord: 108,000 of exposure, 12,000 held. The other one: 10,800 of exposure, 50,000 held.
  const r = runGroupDrill([{ id: "covered", inputs: drill({ avgDailyOnlineSales30: 400, reserveHeld: 50000 }) }, { id: "fjord", inputs: drill({}) }], "fails_today");
  it("one merchant's spare reserve never pays for another's loss", () => {
    expect(r.ead).toBeCloseTo(118800, 6);
    expect(r.covered).toBeCloseTo(12000 + 10800, 6);
    expect(r.uncovered).toBeCloseTo(96000, 6); // pooled, it would wrongly be 56,800
    expect(r.unusedReserve).toBeCloseTo(39200, 6);
  });
  it("lists the largest loss first, and shows what the band targets would have left", () => {
    expect(r.rows.map((x) => x.id)).toEqual(["fjord", "covered"]);
    expect(r.uncoveredAtTarget).toBeCloseTo(54000, 6);
  });
  it("an empty group loses nothing", () => {
    expect(runGroupDrill([], "fails_today")).toMatchObject({ ead: 0, uncovered: 0, rows: [] });
  });
});

describe("Drill: each decision's outcome leaves exactly what the list says it leaves", () => {
  const payout = 1500;
  for (const inputs of [{ ...FJORD, avgOnlineTicket: 800, avgDailyPayout: payout }, { ...FJORD, reserveHeld: 60000, disputeValue90: 5000, avgOnlineTicket: 800, avgDailyPayout: payout }]) {
    const r = runDrill(inputs, "fails_today");
    for (const x of r.preventions) {
      it(`${x.kind}, reserve ${inputs.reserveHeld}`, () => {
        const o = preventionOutcome(x, r.exposure, payout);
        expect(Math.max(0, o.exposure - o.reserve)).toBeCloseTo(x.uncoveredAfter, 6);
      });
    }
  }
});

describe("Reserve release if holding stopped today", () => {
  it("a rolling reserve is handed back evenly over its holding period", () => {
    const s = releaseSchedule({ type: "rolling", balance: 30000, daysHeld: 30, payoutDelayDays: 0, dailyPayout: 1000 });
    expect(s[0]).toEqual({ day: 0, left: 30000 });
    expect(s[2]).toEqual({ day: 15, left: 15000 });
    expect(s.at(-1)).toEqual({ day: 30, left: 0 });
  });
  it("a fixed amount has no release date, a payout delay does", () => {
    expect(releaseSchedule({ type: "fixed", balance: 54000, daysHeld: 0, payoutDelayDays: 0, dailyPayout: 1000 })).toEqual([]);
    expect(releaseSchedule({ type: "fixed", balance: 5000, daysHeld: 0, payoutDelayDays: 5, dailyPayout: 1000 }).at(-1)).toEqual({ day: 5, left: 0 });
    // 20,000 fixed plus five days of payouts: only the payouts come back.
    expect(releaseSchedule({ type: "fixed", balance: 25000, daysHeld: 0, payoutDelayDays: 5, dailyPayout: 1000 }).at(-1)).toEqual({ day: 5, left: 20000 });
  });
});
