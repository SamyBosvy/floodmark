import { REPLY_COST_EUR } from "./disputes";
import type { Network } from "./scheme";
import type { DisputeReason } from "./types";

/** One dispute, as it could have been met: refunded before it was filed, or left to come. */
export interface PreventionCase {
  id: string;
  network: Network;
  reason: DisputeReason;
  amount: number;
}
export interface PreventionFees {
  /** What the network's tool takes for one early refund. */
  visaTool: number;
  mastercardTool: number;
  /** Charged on every dispute that is filed, won or lost. */
  dispute: number;
}
/** Stripe's published list prices, taken as euros: 15 for a Visa resolution, 29 for a Mastercard one, 20 per dispute received. */
export const DEFAULT_FEES: PreventionFees = { visaTool: 15, mastercardTool: 29, dispute: 20 };
export interface PreventionPolicy {
  /** Refund early up to this amount. */
  upTo: number;
  reasons: readonly DisputeReason[];
}
type WinRates = Record<DisputeReason, { rate: number | null }>;

/**
 * What one dispute costs either way. Left to come, it takes the cheaper of the two answers: reply and win some of it
 * back, or accept the loss.
 */
export function costEitherWay(c: PreventionCase, fees: PreventionFees, rates: WinRates): { refund: number; wait: number; extra: number } {
  const refund = c.amount + (c.network === "visa" ? fees.visaTool : fees.mastercardTool);
  const accept = c.amount + fees.dispute;
  const reply = c.amount * (1 - (rates[c.reason].rate ?? 0)) + fees.dispute + REPLY_COST_EUR;
  const wait = Math.min(accept, reply);
  return { refund, wait, extra: refund - wait };
}

export interface RatioBase {
  visaFraudReports: number;
  visaDisputes: number;
  visaPayments: number;
  mcChargebacks: number;
  mcPaymentsLastMonth: number;
}
export interface PreventionResult {
  refunded: number;
  amount: number;
  refund: number;
  wait: number;
  /** What refunding early costs on top of letting the disputes come. Negative when it saves money. */
  extra: number;
  visa: { before: number; after: number; removed: number };
  mastercard: { before: number; after: number; removed: number };
  byReason: Array<{ reason: DisputeReason; count: number; amount: number; refund: number; wait: number; extra: number }>;
}
const share = (a: number, b: number) => (b > 0 ? a / b : 0);

/** This month again, with the policy in place. A fraud report stays in Visa's count whatever is refunded. */
export function simulatePrevention(cases: readonly PreventionCase[], policy: PreventionPolicy, fees: PreventionFees, rates: WinRates, base: RatioBase): PreventionResult {
  const taken = cases.filter((c) => c.amount <= policy.upTo && policy.reasons.includes(c.reason));
  const sum = (list: readonly PreventionCase[]) =>
    list.reduce(
      (s, c) => {
        const x = costEitherWay(c, fees, rates);
        return { count: s.count + 1, amount: s.amount + c.amount, refund: s.refund + x.refund, wait: s.wait + x.wait, extra: s.extra + x.extra };
      },
      { count: 0, amount: 0, refund: 0, wait: 0, extra: 0 },
    );
  const all = sum(taken);
  const visa = taken.filter((c) => c.network === "visa").length;
  const mc = taken.length - visa;
  return {
    refunded: all.count,
    amount: all.amount,
    refund: all.refund,
    wait: all.wait,
    extra: all.extra,
    visa: { before: share(base.visaFraudReports + base.visaDisputes, base.visaPayments), after: share(base.visaFraudReports + Math.max(0, base.visaDisputes - visa), base.visaPayments), removed: visa },
    mastercard: { before: share(base.mcChargebacks, base.mcPaymentsLastMonth), after: share(Math.max(0, base.mcChargebacks - mc), base.mcPaymentsLastMonth), removed: mc },
    byReason: policy.reasons.map((reason) => ({ reason, ...sum(taken.filter((c) => c.reason === reason)) })).filter((r) => r.count > 0),
  };
}

export type WayUnder =
  | { kind: "already" }
  /** Even with every dispute refunded, the fraud reports alone are over the line. */
  | { kind: "impossible"; floor: number }
  | { kind: "refund"; count: number; extra: number; largest: number };

/** The cheapest set of Visa disputes to refund early so that the ratio falls below a line. */
export function cheapestUnder(line: number, cases: readonly PreventionCase[], fees: PreventionFees, rates: WinRates, base: RatioBase): WayUnder {
  const events = base.visaFraudReports + base.visaDisputes;
  const below = (n: number) => share(n, base.visaPayments) < line;
  if (below(events)) return { kind: "already" };
  const visa = cases
    .filter((c) => c.network === "visa")
    .map((c) => ({ c, extra: costEitherWay(c, fees, rates).extra }))
    .sort((a, b) => a.extra - b.extra);
  let extra = 0;
  let largest = 0;
  for (let n = 1; n <= visa.length; n++) {
    extra += visa[n - 1]!.extra;
    largest = Math.max(largest, visa[n - 1]!.c.amount);
    if (below(events - n)) return { kind: "refund", count: n, extra, largest };
  }
  return { kind: "impossible", floor: share(events - visa.length, base.visaPayments) };
}

export const PREVENTION_SOURCES = {
  checkedOn: "2026-12-24",
  visaRatio: "https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf",
  fraudReports: "https://disputed.ai/resources/guides/rdr-cdrn-order-insight-vamp",
  tools: "https://beastinsights.com/blog/chargeback-alerts",
  toolPrices: "https://www.chargeflow.io/blog/chargeback-alert-cost-roi",
  disputeFee: "https://stripe.com/ie/pricing",
} as const;
export const CE3_SOURCES = {
  visaGuide: "https://by.visa.com/dam/VCOM/global/support-legal/documents/merchants-dispute-management-guidelines.pdf",
  change: "https://payments-marketplace.com/insights/visa-compelling-evidence-october-2026/",
} as const;
