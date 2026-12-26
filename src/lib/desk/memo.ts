import { proposalEffect, type Band, type ExposureInputs, type PayoutInputs, type Proposal, type ProposalEffect, type Thresholds } from "@/lib/risk";
import type { MerchantView } from "./portfolio";
import type { DecisionRow, ProposalJson } from "./types";

/** The proposals that change a merchant's reserve or limit. The others have no before and after. */
export function toProposal(p: ProposalJson): Proposal | null {
  if ("type" in p) return p.type === "fixed" ? { kind: "fixed", amount: p.amount } : { kind: "rolling", percentage: p.percentage, daysHeld: p.daysHeld };
  if ("monthlySalesLimit" in p) return { kind: "limit", monthlySalesLimit: p.monthlySalesLimit };
  if ("days" in p) return { kind: "payout_delay", days: p.days };
  return null;
}

/** Whether the reserve calculator can open this proposal. A dispute reply or a band change has nothing to calculate there. */
export const fitsCalculator = (p: ProposalJson): boolean => toProposal(p) !== null || ("action" in p && p.action === "close_account");

const FIELDS = ["avgDailyOnlineSales30", "shareDeliveredLater", "avgDaysToDelivery", "cardSales90", "disputeValue90", "winRate", "sales30", "refunds30", "negativeBalance", "reserveHeld", "avgDailyCardSales30", "avgDailyRefunds30"] as const;

/** The figures the decision itself recorded, when it recorded all that the formulas need. */
function fromSnapshot(d: DecisionRow): { inputs: ExposureInputs; payout: PayoutInputs } | null {
  const s = d.snapshot;
  if (!s || !["A", "B", "C", "D", "E"].includes(String(s["band"])) || FIELDS.some((k) => typeof s[k] !== "number")) return null;
  const n = Object.fromEntries(FIELDS.map((k) => [k, s[k]])) as Record<(typeof FIELDS)[number], number>;
  const { avgDailyCardSales30, avgDailyRefunds30, ...inputs } = n;
  const delay = s["payoutDelayDays"];
  // Without the delay already in place, a new one would be counted on top of it.
  if (d.kind === "payout_delay" && typeof delay !== "number") return null;
  return { inputs: { ...inputs, band: s["band"] as Band }, payout: { avgDailyCardSales30, avgDailyRefunds30, payoutDelayDays: typeof delay === "number" ? delay : 0 } };
}

export interface MemoFigures {
  effect: ProposalEffect;
  /** The day the figures belong to. */
  date: string;
}

/**
 * Before and after for the memo: on the figures recorded with the decision, or on today's for one that is still open.
 * A decision already taken without recorded figures gets none, because today's would describe another day.
 */
export function memoFigures(d: DecisionRow, v: MerchantView | undefined, today: string, t: Thresholds): MemoFigures | null {
  const proposal = toProposal(d.proposal);
  if (!proposal) return null;
  const own = fromSnapshot(d);
  if (own) return { effect: proposalEffect(own.inputs, own.payout, proposal, t), date: d.snapshot_date };
  if (d.status === "Approved" || d.status === "Rejected" || !v) return null;
  return { effect: proposalEffect(v.inputs, v.payout, proposal, t), date: today };
}
