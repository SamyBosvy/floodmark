import type { TrendDay } from "./trend";

/**
 * What customers have paid for and not received yet, laid out by the day it is due. Floodmark holds daily totals with an
 * average delivery time, not single orders, so every day's sales are taken to arrive together. All limits below are
 * Northwind assumptions.
 */
export const RAISE_RULES = {
  /** The money for undelivered orders has grown this much in four weeks. */
  growth: 0.25,
  growthMin: 5_000,
  /** Customers wait this much longer than eight weeks ago. */
  longer: 0.25,
  /** The reserve, with what is on its way, reaches less than half of the target, and this much is uncovered. */
  thin: 0.5,
  thinMin: 10_000,
  /** A raise smaller than this is not worth a decision. */
  minRaise: 5_000,
  /** A rolling reserve stays rolling up to this share of card sales. Above it, the raise is a fixed amount. */
  maxRolling: 0.3,
} as const;

const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const gap = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export interface LedgerStep {
  /** First and last day of the step. */
  from: string;
  to: string;
  due: number;
  /** Still to be delivered once the step is over, if nothing new were sold. */
  left: number;
  /** What the reserve would not cover at the start of the step. */
  uncovered: number;
}
export interface Ledger {
  total: number;
  last: string | null;
  steps: LedgerStep[];
}
/** The service dates of one merchant, from its own daily totals. */
export function ledgerOf(days: readonly TrendDay[], today: string, reserve: number, count = 10): Ledger {
  const due = new Map<number, number>();
  for (const d of days) {
    const amount = d.channel === "online" ? Number(d.sales_eur) * Number(d.share_delivered_later) : 0;
    const ahead = gap(today, d.day) + Math.round(Number(d.avg_days_to_delivery));
    if (amount > 0 && ahead >= 0) due.set(ahead, (due.get(ahead) ?? 0) + amount);
  }
  return steps(due, today, reserve, count);
}

/** Every merchant at once: the same money the exposure counts, coming due evenly over each merchant's delivery time. */
export function portfolioLedger(merchants: ReadonlyArray<{ perDay: number; days: number; reserve: number }>, today: string, count = 12): Ledger {
  const due = new Map<number, number>();
  for (const m of merchants) {
    const whole = Math.floor(m.days);
    for (let i = 0; i < whole; i++) due.set(i, (due.get(i) ?? 0) + m.perDay);
    if (m.days > whole) due.set(whole, (due.get(whole) ?? 0) + m.perDay * (m.days - whole));
  }
  return steps(due, today, merchants.reduce((s, m) => s + m.reserve, 0), count);
}

function steps(due: ReadonlyMap<number, number>, today: string, reserve: number, count: number): Ledger {
  const total = [...due.values()].reduce((s, x) => s + x, 0);
  if (total <= 0) return { total: 0, last: null, steps: [] };
  const furthest = Math.max(...due.keys());
  // Whole weeks, as many as it takes to fit the last delivery.
  const size = Math.max(1, Math.ceil((furthest + 1) / 7 / count)) * 7;
  const out: LedgerStep[] = [];
  let left = total;
  for (let at = 0; at <= furthest; at += size) {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += due.get(i) ?? 0;
    const uncovered = Math.max(0, left - reserve);
    left = Math.max(0, left - sum);
    out.push({ from: shift(today, at), to: shift(today, at + size - 1), due: sum, left, uncovered });
  }
  return { total, last: shift(today, furthest), steps: out };
}

export type RaiseTrigger = { kind: "growth"; from: number; to: number } | { kind: "longer"; from: number; to: number } | { kind: "thin"; share: number };
export interface RaiseInputs {
  /** Undelivered money and delivery days: today, and as they were four and eight weeks ago. */
  futureNow: number;
  future4: number;
  daysNow: number;
  days8: number;
  target: number;
  uncovered: number;
  /** The reserve held, or the higher one it is already growing to. */
  reserve: number;
}
export function raiseTriggers(i: RaiseInputs): RaiseTrigger[] {
  const r = RAISE_RULES;
  const out: RaiseTrigger[] = [];
  if (i.futureNow >= r.growthMin && i.future4 > 0 && i.futureNow >= i.future4 * (1 + r.growth)) out.push({ kind: "growth", from: i.future4, to: i.futureNow });
  if (i.futureNow >= r.growthMin && i.days8 > 0 && i.daysNow >= i.days8 * (1 + r.longer)) out.push({ kind: "longer", from: i.days8, to: i.daysNow });
  if (i.target > 0 && i.uncovered >= r.thinMin && i.reserve < i.target * r.thin) out.push({ kind: "thin", share: i.reserve / i.target });
  return out;
}
