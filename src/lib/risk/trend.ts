import { computeExposure } from "./exposure";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Band, Thresholds } from "./types";

/** One point a week, back far enough for a 90-day dispute window to be complete at the oldest one. */
export const TREND_WEEKS = 39;
const DAY = 86400000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** Totals of the 30 days before a date, as merchant_metrics counts them. */
export interface TrendWindow {
  asOf: string;
  sales30: number;
  onlineSales30: number;
  onlineCount30: number;
  /** Online sales delivered later, and the same multiplied by the days to delivery. */
  lateSales30: number;
  lateDays30: number;
  refunds30: number;
}
export interface TrendPoint {
  date: string;
  /** Sales of the 30 days before. */
  sales: number;
  exposure: number;
  /** Disputes and fraud reports of the 30 days before, and the online payments they are divided by. */
  disputes: number;
  onlineCount: number;
}
export interface TrendDay {
  day: string;
  channel: string;
  payment_count: number;
  sales_eur: number;
  refunds_eur: number;
  share_delivered_later: number;
  avg_days_to_delivery: number;
}
export interface TrendDispute {
  opened_on: string;
  type: "fraud_report" | "dispute";
  amount: number;
}
/** What has no history on record, so today's value is used for every point. */
export interface TrendFixed {
  winRate: number;
  negativeBalance: number;
  band: Band;
}

/** The dates of the points, oldest first. The last one is today. */
export function trendDates(today: string, points = TREND_WEEKS + 1): string[] {
  return Array.from({ length: points }, (_, i) => shift(today, -7 * (points - 1 - i)));
}

export function windowsFromDays(rows: readonly TrendDay[], today: string): TrendWindow[] {
  return trendDates(today).map((asOf) => {
    const from = shift(asOf, -30);
    const w: TrendWindow = { asOf, sales30: 0, onlineSales30: 0, onlineCount30: 0, lateSales30: 0, lateDays30: 0, refunds30: 0 };
    for (const r of rows) {
      if (r.day < from || r.day >= asOf) continue;
      w.sales30 += r.sales_eur;
      w.refunds30 += r.refunds_eur;
      if (r.channel !== "online") continue;
      w.onlineSales30 += r.sales_eur;
      w.onlineCount30 += r.payment_count;
      w.lateSales30 += r.sales_eur * r.share_delivered_later;
      w.lateDays30 += r.sales_eur * r.share_delivered_later * r.avg_days_to_delivery;
    }
    return w;
  });
}

/** The exposure as the same formula would have read it on each date. */
export function trendPoints(windows: readonly TrendWindow[], disputes: readonly TrendDispute[], fixed: TrendFixed, t: Thresholds = DEFAULT_THRESHOLDS): TrendPoint[] {
  return windows.map((w) => {
    const from30 = shift(w.asOf, -30);
    const from90 = shift(w.asOf, -90);
    let count = 0;
    let value90 = 0;
    for (const d of disputes) {
      if (d.opened_on >= w.asOf || d.opened_on < from90) continue;
      if (d.type === "dispute") value90 += d.amount;
      if (d.opened_on >= from30) count += 1;
    }
    const e = computeExposure(
      {
        avgDailyOnlineSales30: w.onlineSales30 / 30,
        shareDeliveredLater: w.onlineSales30 > 0 ? w.lateSales30 / w.onlineSales30 : 0,
        avgDaysToDelivery: w.lateSales30 > 0 ? w.lateDays30 / w.lateSales30 : 0,
        // Card sales cancel out of the formula: value ÷ card sales × card sales.
        cardSales90: 1,
        disputeValue90: value90,
        winRate: fixed.winRate,
        sales30: w.sales30,
        refunds30: w.refunds30,
        negativeBalance: fixed.negativeBalance,
        reserveHeld: 0,
        band: fixed.band,
      },
      t,
    );
    return { date: w.asOf, sales: w.sales30, exposure: e.ead, disputes: count, onlineCount: w.onlineCount30 };
  });
}

export const trendRatio = (p: Pick<TrendPoint, "disputes" | "onlineCount">): number => (p.onlineCount > 0 ? p.disputes / p.onlineCount : 0);

/** Adds merchants up date by date. Every list must cover the same dates. */
export function sumTrends(trends: ReadonlyArray<readonly TrendPoint[]>): TrendPoint[] {
  const out: TrendPoint[] = [];
  for (const points of trends) {
    points.forEach((x, i) => {
      const o = (out[i] ??= { date: x.date, sales: 0, exposure: 0, disputes: 0, onlineCount: 0 });
      o.sales += x.sales;
      o.exposure += x.exposure;
      o.disputes += x.disputes;
      o.onlineCount += x.onlineCount;
    });
  }
  return out;
}

export interface WeekChange {
  before: number;
  change: number;
  /** The three merchants that moved the total most, up or down. */
  movers: Array<{ id: string; change: number }>;
}
/** Exposure today against the same day last week, both read with the same formula. */
export function weekChange(trends: ReadonlyMap<string, readonly TrendPoint[]>): WeekChange {
  const moves = [...trends].map(([id, points]) => ({ id, before: points.at(-2)?.exposure ?? 0, change: (points.at(-1)?.exposure ?? 0) - (points.at(-2)?.exposure ?? 0) }));
  return {
    before: moves.reduce((s, m) => s + m.before, 0),
    change: moves.reduce((s, m) => s + m.change, 0),
    movers: moves.filter((m) => Math.abs(m.change) >= 0.5).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 3).map(({ id, change }) => ({ id, change })),
  };
}
