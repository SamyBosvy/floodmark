/**
 * Closing a merchant's account. The reserve goes back as the claims it covers run out: first the orders still to be
 * delivered, then the disputes customers can raise for 120 days after a delivery.
 */
export const GROUNDS = ["risk", "disputes", "prohibited", "fraud", "leaving"] as const;
export type Ground = (typeof GROUNDS)[number];
/** Grounds that end the account at once. The others get the notice period of the payment services directive. */
export const isImmediate = (g: Ground): boolean => g === "prohibited" || g === "fraud";

export const CLOSURE_RULES = {
  noticeMonths: 2,
  /** Visa 13.1 and Mastercard 4853: from the day the customer was due to receive the order, and in no case beyond 540 days from the payment. */
  disputeDays: 120,
  disputeDaysMax: 540,
  matchDays: 5,
  complaintBusinessDays: 15,
  latestDeliveryDays: 730,
} as const;

/** Mastercard's MATCH codes that can go with a ground. A list entry shuts a business out for five years, so the ground has to fit. */
export const MATCH_CODES: Record<Ground, readonly number[]> = { risk: [9], disputes: [4, 5], prohibited: [10, 13], fraud: [3, 5, 11, 13, 14], leaving: [] };
/** Code 4 needs both in one month: more than 1% of Mastercard sales charged back, worth 5,000 dollars or more. */
export const MATCH_CODE_4 = { ratio: 0.01, value: 5000 } as const;

const DAY = 86400000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const shift = (iso: string, n: number) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10);
const gap = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);

/** The same day some months later, or the last day of a shorter month. */
export function addMonths(iso: string, n: number): string {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
export const earliestLastDay = (g: Ground, today: string): string => (isImmediate(g) || g === "leaving" ? today : addMonths(today, CLOSURE_RULES.noticeMonths));

export interface ClosingFigures {
  /** Paid for and not delivered yet. */
  futureDelivery: number;
  /** Expected chargebacks and refunds. */
  claims: number;
  negativeBalance: number;
  reserve: number;
}
export interface ClosingDates {
  lastDay: string;
  /** The latest date the merchant has promised a delivery for. */
  lastDelivery: string;
}
export const lastDispute = (d: ClosingDates): string => {
  const a = shift(d.lastDelivery, CLOSURE_RULES.disputeDays);
  const b = shift(d.lastDay, CLOSURE_RULES.disputeDaysMax);
  return a < b ? a : b;
};

/** What customers could still claim on a day. Orders run out evenly up to the last delivery, disputes evenly after it. */
export function stillClaimable(f: ClosingFigures, d: ClosingDates, on: string): number {
  const end = lastDispute(d);
  const left = (from: string, to: string) => (on <= from ? 1 : on >= to ? 0 : gap(on, to) / gap(from, to));
  return f.futureDelivery * left(d.lastDay, d.lastDelivery) + f.claims * left(d.lastDelivery, end) + f.negativeBalance;
}

export interface ClosingStep {
  on: string;
  release: number;
  keep: number;
}
/** The dates money goes back, and how much. A date on which nothing would be released is left out, except the last. */
export function closingSchedule(f: ClosingFigures, d: ClosingDates): ClosingStep[] {
  const end = lastDispute(d);
  const half = shift(d.lastDelivery, Math.round(gap(d.lastDelivery, end) / 2));
  const dates = [...new Set([d.lastDay, d.lastDelivery, half, end])].filter((x) => x >= d.lastDay && x <= end).sort();
  const out: ClosingStep[] = [];
  let kept = Math.floor(f.reserve);
  for (const on of dates) {
    const keep = Math.min(kept, Math.ceil(stillClaimable(f, d, on)));
    if (kept - keep > 0 || on === end) out.push({ on, release: kept - keep, keep });
    kept = keep;
  }
  return out;
}
/** What the plan keeps on a day: the level of the last step reached. */
export const plannedKeep = (f: ClosingFigures, d: ClosingDates, on: string): number => closingSchedule(f, d).filter((s) => s.on <= on).at(-1)?.keep ?? Math.floor(f.reserve);

/** What may go back now. Disputes that are still open hold back their own amount, whatever the plan says. */
export function releasable(f: ClosingFigures, d: ClosingDates, on: string, released: number, openDisputes: number): number {
  return Math.max(0, Math.floor(f.reserve - Math.max(plannedKeep(f, d, on), Math.ceil(openDisputes + f.negativeBalance)) - released));
}
/** What Northwind would lose if the merchant failed on the day it stops selling. */
export const closingGap = (f: ClosingFigures): number => Math.max(0, Math.ceil(f.futureDelivery + f.claims + f.negativeBalance - f.reserve));
