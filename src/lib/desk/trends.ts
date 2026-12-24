import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { trendDates, trendPoints, windowsFromDays, type TrendPoint } from "@/lib/risk";
import type { MerchantView, Portfolio } from "./portfolio";
import { disputesQuery, merchantYearQuery, portfolioTrendQuery } from "./queries";
import type { DisputeRow, TrendRow } from "./types";

const fixed = (v: MerchantView) => ({ winRate: v.winRate, negativeBalance: v.m.negative_balance, band: v.band });

/** Every active merchant's trend, from the weekly totals the database returns. */
export function portfolioTrends(p: Portfolio, rows: TrendRow[], disputes: DisputeRow[]): Map<string, TrendPoint[]> {
  const byMerchant = new Map<string, DisputeRow[]>();
  for (const d of disputes) byMerchant.set(d.merchant_id, [...(byMerchant.get(d.merchant_id) ?? []), d]);
  const active = new Map(p.active.map((v) => [v.m.id, v]));
  const out = new Map<string, TrendPoint[]>();
  for (const r of rows) {
    const v = active.get(r.merchant_id);
    if (!v) continue;
    const at = (list: number[], i: number) => Number(list[i] ?? 0);
    const windows = trendDates(p.today, r.sales_30.length).map((asOf, i) => ({ asOf, sales30: at(r.sales_30, i), onlineSales30: at(r.online_sales_30, i), onlineCount30: at(r.online_count_30, i), lateSales30: at(r.late_sales_30, i), lateDays30: at(r.late_days_30, i), refunds30: at(r.refunds_30, i) }));
    out.set(r.merchant_id, trendPoints(windows, byMerchant.get(r.merchant_id) ?? [], fixed(v), p.thresholds));
  }
  return out;
}

/** Null until loaded, and where the database does not offer the weekly totals. */
export function usePortfolioTrends(p: Portfolio): Map<string, TrendPoint[]> | null {
  const { data: rows } = useQuery(portfolioTrendQuery(p.workspaceId));
  const { data: disputes } = useQuery({ ...disputesQuery(p.workspaceId), enabled: Boolean(rows) });
  return useMemo(() => (rows && disputes ? portfolioTrends(p, rows, disputes) : null), [p, rows, disputes]);
}

/** One merchant's trend, from its own daily totals. */
export function useMerchantTrend(v: MerchantView, p: Portfolio) {
  const daily = useQuery(merchantYearQuery(v.m.id, p.today));
  const disputes = useQuery(disputesQuery(p.workspaceId));
  const points = useMemo(
    () => (daily.data && disputes.data ? trendPoints(windowsFromDays(daily.data, p.today), disputes.data.filter((d) => d.merchant_id === v.m.id), fixed(v), p.thresholds) : null),
    [daily.data, disputes.data, v, p],
  );
  return { points, failed: daily.isError || disputes.isError };
}
