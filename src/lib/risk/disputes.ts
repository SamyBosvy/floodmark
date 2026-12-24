import { monthEndProjection } from "./exposure";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { DisputeReason, Thresholds } from "./types";

export type Level = "safe" | "watch" | "act";

/** Visa ratio = (fraud reports + disputes) / settled Visa online payments in the month. Mastercard payments never count. */
export function visaRatio(fraudReports: number, disputes: number, settledVisaPayments: number): number {
  if (settledVisaPayments <= 0) return 0;
  return (fraudReports + disputes) / settledVisaPayments;
}

/** Over Visa's merchant limit only with at least 1,500 counted events AND a ratio of 1.5% or more. */
export function overVisaMerchantLimit(events: number, ratio: number, t: Thresholds = DEFAULT_THRESHOLDS): boolean {
  return events >= t.visaMinEvents && ratio >= t.visaMerchantRatio;
}

/** Mastercard ratio = this month's Mastercard chargebacks / last month's Mastercard transactions. */
export function mastercardRatio(chargebacksThisMonth: number, transactionsLastMonth: number): number {
  if (transactionsLastMonth <= 0) return 0;
  return chargebacksThisMonth / transactionsLastMonth;
}

/** Over Mastercard's limit only with at least 100 chargebacks AND a ratio of 1.5% or more. */
export function overMastercardLimit(chargebacks: number, ratio: number, t: Thresholds = DEFAULT_THRESHOLDS): boolean {
  return chargebacks >= t.mcMinChargebacks && ratio >= t.mcRatio;
}

/**
 * Northwind's own earlier warnings: watch at 0.65%, act at 0.9%.
 * They apply from a handful of events (3 by default), far below Visa's 1,500, so one stray dispute is not a warning.
 */
export function northwindLevel(ratio: number, events: number = Infinity, t: Thresholds = DEFAULT_THRESHOLDS): Level {
  if (events < t.nwMinEvents) return "safe";
  if (ratio >= t.nwAct) return "act";
  if (ratio >= t.nwWatch) return "watch";
  return "safe";
}

/** Where the whole portfolio stands against Visa's acquirer lines (0.5% and 0.7%). */
export function portfolioLevel(ratio: number, t: Thresholds = DEFAULT_THRESHOLDS): Level {
  if (ratio >= t.visaPortfolioLine2) return "act";
  if (ratio >= t.visaPortfolioLine1) return "watch";
  return "safe";
}

/** Card-testing alert when failed payments in a day exceed five times the 30-day average. */
export function cardTestingAlert(failedToday: number, avgFailed30: number, t: Thresholds = DEFAULT_THRESHOLDS): boolean {
  return failedToday >= t.cardTestingMinFailed && failedToday > t.cardTestingMultiple * avgFailed30;
}

export interface MonitorInputs {
  visaFraudReports: number;
  visaDisputes: number;
  visaPaymentsThisMonth: number;
  mcChargebacksThisMonth: number;
  mcTransactionsLastMonth: number;
  daysElapsed: number;
  daysInMonth: number;
}

export interface MonitorRow {
  visaEvents: number;
  visaRatio: number;
  visaOverLimit: boolean;
  visaProjectedEvents: number | null;
  visaProjectedOverLimit: boolean;
  mcRatio: number;
  mcOverLimit: boolean;
  mcProjectedChargebacks: number | null;
  mcProjectedRatio: number | null;
  mcProjectedOverLimit: boolean;
  northwind: Level;
  northwindEvents: number;
}

export function worstLevel(a: Level, b: Level): Level {
  const rank: Record<Level, number> = { safe: 0, watch: 1, act: 2 };
  return rank[a] >= rank[b] ? a : b;
}

export function monitorRow(i: MonitorInputs, t: Thresholds = DEFAULT_THRESHOLDS): MonitorRow {
  const visaEvents = i.visaFraudReports + i.visaDisputes;
  const vRatio = visaRatio(i.visaFraudReports, i.visaDisputes, i.visaPaymentsThisMonth);
  const projEvents = monthEndProjection(visaEvents, i.daysElapsed, i.daysInMonth);
  const mRatio = mastercardRatio(i.mcChargebacksThisMonth, i.mcTransactionsLastMonth);
  const projCb = monthEndProjection(i.mcChargebacksThisMonth, i.daysElapsed, i.daysInMonth);
  const projMcRatio = projCb === null ? null : mastercardRatio(projCb, i.mcTransactionsLastMonth);
  return {
    visaEvents,
    visaRatio: vRatio,
    visaOverLimit: overVisaMerchantLimit(visaEvents, vRatio, t),
    visaProjectedEvents: projEvents,
    // Events and payments both grow through the month, so the ratio is held and the event count projected.
    visaProjectedOverLimit: projEvents !== null && overVisaMerchantLimit(projEvents, vRatio, t),
    mcRatio: mRatio,
    mcOverLimit: overMastercardLimit(i.mcChargebacksThisMonth, mRatio, t),
    mcProjectedChargebacks: projCb,
    mcProjectedRatio: projMcRatio,
    mcProjectedOverLimit: projCb !== null && projMcRatio !== null && overMastercardLimit(projCb, projMcRatio, t),
    northwind:
      // The stricter of the two readings, each judged on its own event count.
      worstLevel(northwindLevel(vRatio, visaEvents, t), northwindLevel(mRatio, i.mcChargebacksThisMonth, t)),
    northwindEvents: visaEvents + i.mcChargebacksThisMonth,
  };
}

export type EvidenceType =
  | "authentication_record"
  | "device_match"
  | "delivery_record"
  | "customer_message"
  | "product_description"
  | "terms_accepted"
  | "cancellation_log"
  | "transaction_records"
  | "refund_record"
  | "purchase_history";

export interface ChecklistItem {
  type: EvidenceType;
  required: boolean;
  /** The evidence must be dated on or after the payment date. */
  afterPayment?: boolean;
}

/**
 * What each dispute reason needs before a reply can be sent. A purchase history that meets Visa's Compelling Evidence 3.0
 * (checked before it can be filed, see ce3.ts) stands in for the 3-D Secure record.
 */
export const EVIDENCE_CHECKLIST: Record<DisputeReason, ChecklistItem[]> = {
  fraud: [
    { type: "authentication_record", required: true },
    { type: "device_match", required: false },
  ],
  not_received: [
    { type: "delivery_record", required: true, afterPayment: true },
    { type: "customer_message", required: false },
  ],
  not_as_described: [
    { type: "product_description", required: true },
    { type: "customer_message", required: true },
  ],
  cancelled_subscription: [
    { type: "terms_accepted", required: true },
    { type: "cancellation_log", required: true },
  ],
  duplicate: [
    { type: "transaction_records", required: true },
    { type: "refund_record", required: false },
  ],
};

export interface EvidenceItem {
  type: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
}

export interface ChecklistResult {
  items: Array<ChecklistItem & { status: "attached" | "missing" | "dated_before_payment" }>;
  missing: EvidenceType[];
  datedBeforePayment: EvidenceType[];
  canReply: boolean;
}

export function checkEvidence(
  reason: DisputeReason,
  evidence: ReadonlyArray<EvidenceItem>,
  paymentDate: string,
): ChecklistResult {
  const history = reason === "fraud" && evidence.some((e) => e.type === "purchase_history");
  const list: ChecklistItem[] = history ? [{ type: "purchase_history", required: true }, ...EVIDENCE_CHECKLIST.fraud.map((x) => ({ ...x, required: false }))] : EVIDENCE_CHECKLIST[reason];
  const items = list.map((item) => {
    const matches = evidence.filter((e) => e.type === item.type);
    let status: "attached" | "missing" | "dated_before_payment" = "missing";
    if (matches.length > 0) {
      status =
        item.afterPayment && !matches.some((e) => e.date >= paymentDate) ? "dated_before_payment" : "attached";
    }
    return { ...item, status };
  });
  const missing = items.filter((i) => i.required && i.status === "missing").map((i) => i.type);
  const datedBeforePayment = items
    .filter((i) => i.required && i.status === "dated_before_payment")
    .map((i) => i.type);
  return { items, missing, datedBeforePayment, canReply: missing.length === 0 && datedBeforePayment.length === 0 };
}

/** Below this many decided disputes a merchant's own win rate says nothing, so the portfolio rate is used. A Northwind assumption, also used in the SQL library. */
export const MIN_DECIDED_FOR_OWN_WIN_RATE = 10;

export interface WinRate {
  won: number;
  lost: number;
  rate: number | null;
}

export function winRateByReason(
  disputes: ReadonlyArray<{ reason: DisputeReason; outcome: string | null }>,
): Record<DisputeReason, WinRate> {
  const out: Record<DisputeReason, WinRate> = {
    fraud: { won: 0, lost: 0, rate: null },
    not_received: { won: 0, lost: 0, rate: null },
    not_as_described: { won: 0, lost: 0, rate: null },
    cancelled_subscription: { won: 0, lost: 0, rate: null },
    duplicate: { won: 0, lost: 0, rate: null },
  };
  for (const d of disputes) {
    const r = out[d.reason];
    if (d.outcome === "won") r.won += 1;
    else if (d.outcome === "lost") r.lost += 1;
  }
  for (const r of Object.values(out)) {
    const n = r.won + r.lost;
    r.rate = n > 0 ? r.won / n : null;
  }
  return out;
}

/** What one reply costs: about 20 minutes of a specialist at 45 euros an hour. A Northwind assumption. */
export const REPLY_COST_EUR = 15;
/** Losses accepted together in one go. A checker still has to read the list. */
export const MAX_BULK_LOSSES = 25;

export interface ReplyAdvice {
  action: "reply" | "get_evidence" | "accept_loss";
  why: "worth_it" | "ce3" | "evidence_missing" | "evidence_misdated" | "too_small" | "too_late";
  /** What a reply brings back on average: the amount times the win rate. */
  recovery: number;
  /** The amount above which a reply is worth its cost. Null when no reply of this kind was ever won. */
  breakEven: number | null;
}

/**
 * Weighs what a reply brings back against what it costs. A dispute worth replying to is only given up when its
 * deadline has passed; when evidence is missing, the advice is to get it.
 */
export function replyAdvice(i: { amount: number; check: ChecklistResult; winRate: number | null; daysLeft: number; ce3?: boolean }): ReplyAdvice {
  // With Compelling Evidence 3.0 met the loss moves back to the issuer, so past win rates say nothing.
  const rate = i.ce3 ? 1 : (i.winRate ?? 0);
  const recovery = i.amount * rate;
  const base = { recovery, breakEven: rate > 0 ? REPLY_COST_EUR / rate : null };
  if (i.daysLeft < 0) return { ...base, action: "accept_loss", why: "too_late" };
  if (recovery <= REPLY_COST_EUR) return { ...base, action: "accept_loss", why: "too_small" };
  if (i.check.canReply) return { ...base, action: "reply", why: i.ce3 ? "ce3" : "worth_it" };
  return { ...base, action: "get_evidence", why: i.check.missing.length > 0 ? "evidence_missing" : "evidence_misdated" };
}

/** Days until the reply deadline; negative when it has passed. */
export function daysUntil(deadline: string, today: string): number {
  const a = Date.UTC(+deadline.slice(0, 4), +deadline.slice(5, 7) - 1, +deadline.slice(8, 10));
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round((a - b) / 86400000);
}

export function isDueSoon(deadline: string, today: string, t: Thresholds = DEFAULT_THRESHOLDS): boolean {
  return daysUntil(deadline, today) <= t.disputeDueRedDays;
}
