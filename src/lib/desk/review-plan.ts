import { planReview, reviewTriggers, type ReviewPlan, type ReviewSignals } from "@/lib/risk";
import type { MerchantView, Portfolio } from "./portfolio";
import type { AuditRow, DecisionRow, TrendRow } from "./types";

export interface Review extends ReviewPlan {
  v: MerchantView;
  /** A proposal on this merchant is already with a checker. */
  waiting: DecisionRow | undefined;
}
const WEEKS_BEFORE = 13;

export function signalsOf(v: MerchantView, trend: TrendRow | undefined): ReviewSignals {
  const at = (list: number[] | undefined, back: number) => Number(list?.[list.length - 1 - back] ?? 0);
  const rate = (back: number) => (at(trend?.sales_30, back) > 0 ? at(trend?.refunds_30, back) / at(trend?.sales_30, back) : null);
  const days = (back: number) => (at(trend?.late_sales_30, back) > 0 ? at(trend?.late_days_30, back) / at(trend?.late_sales_30, back) : null);
  return {
    sales14: v.metrics.sales_14,
    salesPrior30: v.metrics.sales_prior_30,
    refundRate: v.metrics.sales_30 > 0 ? v.metrics.refunds_30 / v.metrics.sales_30 : 0,
    // Without the weekly totals nothing can be compared, so the rate itself stands in and no spike is claimed.
    refundRateBefore: trend ? rate(WEEKS_BEFORE) : 1,
    deliveryDays: trend ? days(0) : null,
    deliveryDaysBefore: trend ? days(WEEKS_BEFORE) : null,
  };
}

/** What counts as looking at a merchant: a completed review, or a decision taken on its terms. Dispute replies do not, and neither does anything dated before the merchant joined. */
export function planFor(v: MerchantView, today: string, decisions: readonly DecisionRow[], audit: readonly AuditRow[], trend: TrendRow | undefined): ReviewPlan {
  let last: string | null = null;
  let askedFor: string | null = null;
  for (const d of decisions) if (d.merchant_id === v.m.id && d.kind !== "dispute_reply" && d.decided_at && d.decided_at.slice(0, 10) >= v.m.onboarded_on && (!last || d.decided_at > last)) last = d.decided_at;
  for (const a of audit) {
    if (a.action !== "review.completed" || a.merchant_id !== v.m.id || (last && a.at <= last)) continue;
    last = a.at;
    const next = (a.after as { next_review?: unknown } | null)?.next_review;
    askedFor = typeof next === "string" ? next : null;
  }
  return planReview({ band: v.band, today, onboardedOn: v.m.onboarded_on, lastReview: last, askedFor, triggers: reviewTriggers(signalsOf(v, trend)) });
}

export function planReviews(p: Portfolio, decisions: DecisionRow[], audit: AuditRow[], trends: TrendRow[] | null): Review[] {
  const group = <T extends { merchant_id: string | null }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) if (r.merchant_id) map.set(r.merchant_id, [...(map.get(r.merchant_id) ?? []), r]);
    return map;
  };
  const byDecision = group(decisions);
  const byAudit = group(audit.filter((a) => a.action === "review.completed"));
  const byTrend = new Map((trends ?? []).map((r) => [r.merchant_id, r]));
  return p.active
    .map((v) => {
      const own = byDecision.get(v.m.id) ?? [];
      return { v, waiting: own.find((d) => d.status === "Submitted"), ...planFor(v, p.today, own, byAudit.get(v.m.id) ?? [], byTrend.get(v.m.id)) };
    })
    .sort((a, b) => {
      // What cannot wait comes first, the most money at risk on top. The rest follows by date.
      const [x, y] = [needsReview(a), needsReview(b)];
      if (x !== y) return x ? -1 : 1;
      return (x ? 0 : a.due.localeCompare(b.due)) || b.v.exposure.uncovered - a.v.exposure.uncovered;
    });
}

/** The reviews that cannot wait, for the lists that point to them. */
export const needsReview = (r: Pick<Review, "state">): boolean => r.state !== "planned";
