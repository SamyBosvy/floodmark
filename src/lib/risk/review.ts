import type { Band } from "./types";

const DAY = 86400000;
const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const shift = (iso: string, days: number) => new Date(ms(iso) + days * DAY).toISOString().slice(0, 10);

/** Longest time between two reviews, by band. A Northwind assumption. */
export const REVIEW_DAYS: Record<Band, number> = { A: 365, B: 180, C: 90, D: 30, E: 14 };
/** What brings a review forward. Northwind assumptions; the first two are where the score model gives 15 of 20 points. */
export const REVIEW_TRIGGERS = {
  salesJump: 2,
  /** Below this much in 14 days, a jump is noise. */
  salesMin: 5000,
  refundRate: 0.08,
  refundRise: 1.5,
  deliveryDays: 7,
  deliveryRise: 1.25,
  /** A review answers the triggers of the days before it, so it silences them for this long. */
  quietDays: 30,
} as const;

export interface ReviewSignals {
  sales14: number;
  /** Sales of the 30 days before those 14. */
  salesPrior30: number;
  refundRate: number;
  /** The same rates 13 weeks ago. Null for a merchant that was not selling yet. */
  refundRateBefore: number | null;
  deliveryDays: number | null;
  deliveryDaysBefore: number | null;
}
export type ReviewTrigger =
  | { kind: "sales_jump"; times: number }
  | { kind: "refund_spike"; rate: number; before: number | null }
  | { kind: "longer_delivery"; days: number; before: number };

export function reviewTriggers(s: ReviewSignals): ReviewTrigger[] {
  const r = REVIEW_TRIGGERS;
  const out: ReviewTrigger[] = [];
  const times = s.salesPrior30 > 0 ? s.sales14 / 14 / (s.salesPrior30 / 30) : 0;
  if (times >= r.salesJump && s.sales14 >= r.salesMin) out.push({ kind: "sales_jump", times });
  if (s.refundRate >= r.refundRate && (s.refundRateBefore === null || s.refundRate >= s.refundRateBefore * r.refundRise)) out.push({ kind: "refund_spike", rate: s.refundRate, before: s.refundRateBefore });
  const { deliveryDays: d, deliveryDaysBefore: b } = s;
  if (d !== null && b !== null && d - b >= r.deliveryDays && d >= b * r.deliveryRise) out.push({ kind: "longer_delivery", days: d, before: b });
  return out;
}

export interface ReviewPlan {
  due: string;
  /** The last review on record: a completed review, or a decision someone took on the merchant's terms. */
  last: string | null;
  every: number;
  triggers: ReviewTrigger[];
  state: "overdue" | "now" | "planned";
}

/**
 * When a merchant is next reviewed. The band sets the longest interval, and a reviewer may ask for an earlier date but
 * not a later one. A merchant without any review on record keeps to a cycle counted from the day it joined.
 */
export function planReview(i: { band: Band; today: string; onboardedOn: string; lastReview: string | null; askedFor: string | null; triggers: ReviewTrigger[] }): ReviewPlan {
  const every = REVIEW_DAYS[i.band];
  let due: string;
  if (i.lastReview) {
    const latest = shift(i.lastReview, every);
    due = i.askedFor && i.askedFor > i.lastReview.slice(0, 10) && i.askedFor < latest ? i.askedFor : latest;
  } else {
    const age = Math.max(0, Math.round((ms(i.today) - ms(i.onboardedOn)) / DAY));
    due = shift(i.onboardedOn, Math.max(1, Math.ceil(age / every)) * every);
  }
  const quiet = i.lastReview !== null && (ms(i.today) - ms(i.lastReview)) / DAY < REVIEW_TRIGGERS.quietDays;
  const triggers = quiet ? [] : i.triggers;
  const base = { last: i.lastReview, every, triggers };
  if (due < i.today) return { ...base, due, state: "overdue" };
  if (triggers.length > 0 || due === i.today) return { ...base, due: i.today, state: "now" };
  return { ...base, due, state: "planned" };
}

/** The days a calendar page shows: whole weeks, Monday first, around one month. */
export function monthGrid(month: string): string[] {
  const first = `${month.slice(0, 7)}-01`;
  const lead = (new Date(ms(first)).getUTCDay() + 6) % 7;
  const start = shift(first, -lead);
  const last = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const weeks = Math.ceil((lead + Number(last.slice(8, 10))) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => shift(start, i));
}
export const shiftMonth = (month: string, by: number): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);
/** The latest date a reviewer may choose for the next review. */
export const latestReview = (band: Band, today: string): string => shift(today, REVIEW_DAYS[band]);
