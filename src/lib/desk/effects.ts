import { diffDays } from "@/lib/format";
import { latestReview, proposalEffect, reserveOnDay, type ReviewTrigger, type Thresholds } from "@/lib/risk";
import { toProposal } from "./memo";
import type { MerchantView } from "./portfolio";
import type { ProposalJson } from "./types";

/** Without payouts to hold it from, a reserve has no end date; the desk plans for a year. */
const MAX_BUILD_DAYS = 365;

export interface ApprovedReserve {
  type: "rolling" | "fixed";
  percentage: number;
  days_held: number;
  balance: number;
  target_balance: number;
  build_days: number;
  payout_delay_days: number;
  monthly_sales_limit: number | null;
}

/** The figures a proposal rests on, as they are kept with it. */
export function figuresOf(view: MerchantView) {
  const e = view.exposure;
  return {
    ...view.inputs,
    ead: e.ead,
    uncovered: e.uncovered,
    expectedLoss: e.expectedLoss,
    targetReserve: e.targetReserve,
    avgDailyCardSales30: view.payout.avgDailyCardSales30,
    avgDailyRefunds30: view.payout.avgDailyRefunds30,
    payoutDelayDays: view.payout.payoutDelayDays ?? 0,
  };
}

/** What the log keeps of a completed review, or null when the date asked for is not allowed. */
export function reviewEntry(view: MerchantView, nextOn: string, today: string, triggers: readonly ReviewTrigger[]) {
  if (view.m.status !== "active" || nextOn <= today || nextOn > latestReview(view.band, today)) return null;
  return {
    action: "review.completed",
    entity: "merchant",
    entityId: view.m.name,
    merchantId: view.m.id,
    after: { next_review: nextOn, band: view.band, uncovered: Math.round(view.exposure.uncovered), triggers: triggers.map((x) => x.kind) },
  };
}

/** The merchant's terms once a proposal is approved. The server stores them; the demo keeps them in memory. */
export function approvedReserve(view: MerchantView, json: ProposalJson, t: Thresholds, today: string): ApprovedReserve | null {
  const proposal = toProposal(json);
  if (!proposal) return null;
  const effect = proposalEffect(view.inputs, view.payout, proposal, t);
  const current = view.reserve;
  // A reserve still filling up keeps doing so when the new decision only adds a delay or a sales limit.
  const pending = proposal.kind === "limit" || proposal.kind === "payout_delay" ? Math.max(0, (current?.target_balance ?? 0) - (current?.balance ?? 0)) : 0;
  const pendingDays = pending > 0 && current?.full_on ? diffDays(current.full_on, today) : 0;
  const cents = (n: number) => Math.round(n * 100) / 100;
  return {
    type: proposal.kind === "rolling" ? "rolling" : proposal.kind === "fixed" ? "fixed" : (current?.type ?? "fixed"),
    percentage: proposal.kind === "rolling" ? proposal.percentage : (current?.percentage ?? 0),
    days_held: proposal.kind === "rolling" ? proposal.daysHeld : (current?.days_held ?? 0),
    // Approval holds nothing by itself: the balance starts from what is held today and fills up from payouts.
    balance: cents(reserveOnDay(effect, 0)),
    target_balance: cents(effect.reserveAfter + pending),
    build_days: Math.max(pendingDays, Math.min(MAX_BUILD_DAYS, effect.buildDays)),
    payout_delay_days: proposal.kind === "payout_delay" ? proposal.days : (current?.payout_delay_days ?? 0),
    monthly_sales_limit: proposal.kind === "limit" ? proposal.monthlySalesLimit : (current?.monthly_sales_limit ?? null),
  };
}
