import { computeExposure, type ExposureInputs, type ExposureResult } from "./exposure";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Thresholds } from "./types";

export type Proposal =
  | { kind: "rolling"; percentage: number; daysHeld: number }
  | { kind: "fixed"; amount: number }
  | { kind: "payout_delay"; days: number }
  | { kind: "limit"; monthlySalesLimit: number };

export interface PayoutInputs {
  /** Average daily card sales, last 30 days. */
  avgDailyCardSales30: number;
  /** Average daily refunds, last 30 days. */
  avgDailyRefunds30: number;
  /** Payout delay already in place, in days. The reserve held includes the money it holds back. */
  payoutDelayDays?: number;
}

export interface ProposalEffect {
  before: ExposureResult;
  after: ExposureResult;
  /** Reserve balance once the proposal is fully in place. */
  reserveAfter: number;
  dailyPayoutBefore: number;
  /** Daily payout while the reserve builds up (rolling) or with the limit in place. */
  dailyPayoutAfter: number;
  /** Money withheld once, for fixed amounts and payout delays. */
  oneOffHeld: number;
  /** How many days of normal payouts the one-off amount represents. */
  daysOfPayoutsHeld: number;
  /** Days until the reserve reaches its final level. Infinity when there are no payouts to hold it from. */
  buildDays: number;
}

/**
 * The reserve in place some days after approval. Nothing is held on approval day beyond what was already there:
 * the balance moves in a straight line from the reserve held to its final level, as payouts are held back.
 */
export function reserveOnDay(e: Pick<ProposalEffect, "before" | "reserveAfter" | "buildDays">, day: number): number {
  const held = e.before.reserveHeld;
  if (e.buildDays <= 0) return e.reserveAfter;
  if (!Number.isFinite(e.buildDays)) return held;
  return held + (e.reserveAfter - held) * Math.min(1, Math.max(0, day) / e.buildDays);
}

/** A few days worth showing on the way: approval day, the quarters, and the day the reserve is complete. */
export function buildCheckpoints(buildDays: number): number[] {
  if (buildDays <= 0 || !Number.isFinite(buildDays)) return [];
  return Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((q) => Math.round(buildDays * q))));
}

/** Where the calculator starts: the band target, but never less than the reserve already held. */
export function startingReserve(e: Pick<ExposureResult, "targetReserve" | "reserveHeld">): number {
  return Math.max(Math.round(e.targetReserve / 100) * 100, e.reserveHeld);
}

/**
 * Before/after of a reserve or limit proposal.
 * - rolling: holds a percentage of each day's card sales for N days; steady balance = daily card sales x % x days.
 * - fixed: holds one amount, taken from the next payouts.
 * - payout delay: payouts arrive N days later, so N days of sales are always held. A new delay replaces the old one:
 *   only the difference is added, or paid out when the new delay is shorter.
 * - limit: caps monthly online sales, which caps the future-delivery exposure.
 */
export function proposalEffect(
  inputs: ExposureInputs,
  payout: PayoutInputs,
  p: Proposal,
  t: Thresholds = DEFAULT_THRESHOLDS,
): ProposalEffect {
  const before = computeExposure(inputs, t);
  const dailyPayoutBefore = Math.max(0, payout.avgDailyCardSales30 - payout.avgDailyRefunds30);
  let afterInputs: ExposureInputs = inputs;
  let reserveAfter = inputs.reserveHeld;
  let dailyPayoutAfter = dailyPayoutBefore;
  let oneOffHeld = 0;

  if (p.kind === "rolling") {
    const pct = Math.min(1, Math.max(0, p.percentage));
    reserveAfter = payout.avgDailyCardSales30 * pct * Math.max(0, p.daysHeld);
    dailyPayoutAfter = Math.max(0, payout.avgDailyCardSales30 * (1 - pct) - payout.avgDailyRefunds30);
    afterInputs = { ...inputs, reserveHeld: reserveAfter };
  } else if (p.kind === "fixed") {
    reserveAfter = Math.max(0, p.amount);
    oneOffHeld = Math.max(0, reserveAfter - inputs.reserveHeld);
    afterInputs = { ...inputs, reserveHeld: reserveAfter };
  } else if (p.kind === "payout_delay") {
    const heldByOldDelay = Math.min(inputs.reserveHeld, dailyPayoutBefore * Math.max(0, payout.payoutDelayDays ?? 0));
    reserveAfter = inputs.reserveHeld - heldByOldDelay + dailyPayoutBefore * Math.max(0, p.days);
    oneOffHeld = Math.max(0, reserveAfter - inputs.reserveHeld);
    afterInputs = { ...inputs, reserveHeld: reserveAfter };
  } else {
    const cap = Math.max(0, p.monthlySalesLimit) / 30;
    const cappedDaily = Math.min(inputs.avgDailyOnlineSales30, cap);
    const factor = inputs.avgDailyOnlineSales30 > 0 ? cappedDaily / inputs.avgDailyOnlineSales30 : 1;
    afterInputs = { ...inputs, avgDailyOnlineSales30: cappedDaily };
    dailyPayoutAfter = dailyPayoutBefore * factor;
  }

  const after = computeExposure(afterInputs, t);
  const rise = reserveAfter - inputs.reserveHeld;
  // A rolling reserve is complete after its holding period. A one-off amount takes as many days as the payouts it is held from.
  const buildDays =
    p.kind === "rolling" ? (rise > 0 && payout.avgDailyCardSales30 <= 0 ? Infinity : Math.max(0, p.daysHeld))
    : rise > 0.005 ? (dailyPayoutBefore > 0 ? Math.ceil(rise / dailyPayoutBefore) : Infinity)
    : 0;
  return {
    before,
    after,
    reserveAfter,
    dailyPayoutBefore,
    dailyPayoutAfter,
    oneOffHeld,
    daysOfPayoutsHeld: dailyPayoutBefore > 0 ? oneOffHeld / dailyPayoutBefore : 0,
    buildDays,
  };
}

export interface ReleaseStep {
  /** Days from today. */
  day: number;
  /** What is still held that day. */
  left: number;
}
/**
 * How today's reserve would be handed back if holding stopped today.
 * A rolling reserve returns each day's share once its holding period is over; payments are taken as even over the
 * period, so the balance falls in a straight line. A payout delay runs out the same way, for the payouts it holds.
 * A fixed amount has no date: it stays until somebody decides to release it.
 */
export function releaseSchedule(r: { type: "rolling" | "fixed"; balance: number; daysHeld: number; payoutDelayDays: number; dailyPayout: number }): ReleaseStep[] {
  const days = r.type === "rolling" ? r.daysHeld : r.payoutDelayDays;
  const leaves = r.type === "rolling" ? r.balance : Math.min(r.balance, days * r.dailyPayout);
  if (days <= 0 || leaves <= 0) return [];
  return Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((q) => Math.round(days * q)))).map((day) => ({ day, left: r.balance - leaves * (day / days) }));
}
