import { mastercardRatio, northwindLevel, visaRatio, worstLevel, type Level } from "./disputes";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { DisputeReason, Thresholds } from "./types";

/**
 * Bringing a merchant's disputes back down. The plan sets a falling target for each month, and every month is then
 * counted the way the schemes count it. The path and its length are Northwind assumptions; three months in a row below
 * the line is what Mastercard asks before it lets a merchant out of its chargeback programme.
 */
export const PLAN_LENGTHS = [3, 4, 6] as const;
export const CLEAN_MONTHS = 3;
export const PLAN_SCHEMES = ["visa", "mastercard"] as const;
export type PlanScheme = (typeof PLAN_SCHEMES)[number];
export type Ratios = Record<PlanScheme, number>;

export const MEASURES = ["secure", "checks", "tracking", "dates", "describe", "returns", "cancel", "reminder", "double", "name", "answer", "early"] as const;
export type Measure = (typeof MEASURES)[number];
/** What helps against each reason. The last three help against all of them. */
export const MEASURES_FOR: Record<DisputeReason, readonly Measure[]> = {
  fraud: ["secure", "checks"],
  not_received: ["tracking", "dates"],
  not_as_described: ["describe", "returns"],
  cancelled_subscription: ["cancel", "reminder"],
  duplicate: ["double"],
};
export const MEASURES_ANY: readonly Measure[] = ["name", "answer", "early"];
/** A reason counts as a cause from this share of the last 90 days. */
export const CAUSE_SHARE = 0.2;

export interface PlanDay {
  day: string;
  channel: string;
  payment_count: number;
  visa_payments?: number;
}
export interface PlanDispute {
  opened_on: string;
  network: PlanScheme;
  type: "fraud_report" | "dispute";
  reason: DisputeReason;
}
export interface PlanMonth {
  month: string;
  /** Visa counts disputes and fraud reports against this month's online payments. */
  visa: { events: number; payments: number; ratio: number };
  /** Mastercard counts chargebacks against last month's payments. */
  mastercard: { events: number; payments: number; ratio: number };
}
export const nextMonth = (month: string, by = 1): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);

export function monthFigures(days: readonly PlanDay[], disputes: readonly PlanDispute[], month: string): PlanMonth {
  const before = nextMonth(month, -1);
  let [visaPayments, mcPayments] = [0, 0];
  for (const d of days) {
    const m = d.day.slice(0, 7);
    const visa = Number(d.visa_payments ?? 0);
    if (m === month && d.channel === "online") visaPayments += visa;
    if (m === before && d.channel !== "invoice") mcPayments += d.payment_count - visa;
  }
  const mine = disputes.filter((d) => d.opened_on.slice(0, 7) === month);
  const visaEvents = mine.filter((d) => d.network === "visa").length;
  const mcEvents = mine.filter((d) => d.network === "mastercard" && d.type === "dispute").length;
  return {
    month,
    visa: { events: visaEvents, payments: visaPayments, ratio: visaRatio(visaEvents, 0, visaPayments) },
    mastercard: { events: mcEvents, payments: mcPayments, ratio: mastercardRatio(mcEvents, mcPayments) },
  };
}
export const monthLevel = (m: PlanMonth, t: Thresholds = DEFAULT_THRESHOLDS): Level => worstLevel(northwindLevel(m.visa.ratio, m.visa.events, t), northwindLevel(m.mastercard.ratio, m.mastercard.events, t));

/** Where the plan starts: the worse of the last full month and the running one, for each scheme. */
export const startRatios = (last: PlanMonth, now: PlanMonth): Ratios => ({ visa: Math.max(last.visa.ratio, now.visa.ratio), mastercard: Math.max(last.mastercard.ratio, now.mastercard.ratio) });

/** The target of the plan's nth month: a straight line down to Northwind's watch line, and that line from then on. */
export function targetOf(start: number, n: number, length: number, t: Thresholds = DEFAULT_THRESHOLDS): number {
  const goal = t.nwWatch;
  return start <= goal || n >= length ? goal : start - ((start - goal) * n) / length;
}
/** How many events a month may have and still meet its target. Below the smallest number the desk judges, any count will do. */
export const allowedEvents = (target: number, payments: number, t: Thresholds = DEFAULT_THRESHOLDS): number => Math.max(t.nwMinEvents - 1, Math.ceil(target * payments - 1e-9) - 1);

export interface PlanProgress extends PlanMonth {
  /** The plan's nth month, from 1. */
  n: number;
  targets: Ratios;
  met: Record<PlanScheme, boolean>;
  verdict: "met" | "missed" | "running";
  /** Below Northwind's line on both schemes. */
  clean: boolean;
}
export interface PlanTerms {
  first: string;
  length: number;
  start: Ratios;
}
/** Every month of the plan so far. The running month is shown but not judged. */
export function planProgress(plan: PlanTerms, days: readonly PlanDay[], disputes: readonly PlanDispute[], today: string, t: Thresholds = DEFAULT_THRESHOLDS): PlanProgress[] {
  const out: PlanProgress[] = [];
  const now = today.slice(0, 7);
  for (let n = 1, month = plan.first; month <= now && n <= 24; n++, month = nextMonth(month)) {
    const m = monthFigures(days, disputes, month);
    const targets = { visa: targetOf(plan.start.visa, n, plan.length, t), mastercard: targetOf(plan.start.mastercard, n, plan.length, t) };
    const ok = (s: PlanScheme) => m[s].events < t.nwMinEvents || m[s].ratio < targets[s];
    const met = { visa: ok("visa"), mastercard: ok("mastercard") };
    out.push({ ...m, n, targets, met, verdict: month === now ? "running" : met.visa && met.mastercard ? "met" : "missed", clean: monthLevel(m, t) === "safe" });
  }
  return out;
}

export const PLAN_STATES = ["started", "on", "behind", "off", "solved"] as const;
export type PlanState = (typeof PLAN_STATES)[number];
/** One missed month is a warning, two in a row mean the plan does not work. */
export function planState(progress: readonly PlanProgress[]): { state: PlanState; clean: number } {
  const done = progress.filter((m) => m.verdict !== "running");
  let clean = 0;
  for (let i = done.length - 1; i >= 0 && done[i]!.clean; i--) clean++;
  const [last, before] = [done.at(-1), done.at(-2)];
  const state = clean >= CLEAN_MONTHS ? "solved" : !last ? "started" : last.verdict === "met" ? "on" : before?.verdict === "missed" ? "off" : "behind";
  return { state, clean };
}

/** The reasons behind the disputes and fraud reports of the 90 days before a date, most frequent first. */
export function causesOf(disputes: readonly PlanDispute[], today: string): Array<{ reason: DisputeReason; count: number; share: number }> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400000).toISOString().slice(0, 10);
  const mine = disputes.filter((d) => d.opened_on >= from && d.opened_on <= today);
  const map = new Map<DisputeReason, number>();
  for (const d of mine) map.set(d.reason, (map.get(d.reason) ?? 0) + 1);
  return [...map].map(([reason, count]) => ({ reason, count, share: count / mine.length })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}
export const measuresFor = (reasons: readonly DisputeReason[]): Measure[] => [...reasons.flatMap((r) => MEASURES_FOR[r]), ...MEASURES_ANY];
