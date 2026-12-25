/**
 * How the card schemes watch an acquirer and its merchants. The lines in force come from the thresholds in Settings; what
 * stands here is the arithmetic around them, the fines, and what is announced for later.
 */
export const PROGRAMMES = {
  checkedOn: "2026-12-25",
  /** Dollars per fraud report or dispute, as payment companies report them. Visa's fact sheet names no fee. */
  visaFee: { watch: 4, act: 8 },
  /** Mastercard from 1 April 2027, as payment companies report it. Not in Mastercard's public rules yet. */
  gmap: { from: "2027-04-01", line1: 0.005, line2: 0.007, minEvents: 1_500 },
  high: { ratio: 0.03, chargebacks: 300 },
  recovery: { perChargeback: 5, above: 300, fromMonth: 4 },
} as const;
export const PROGRAMME_SOURCES = {
  visa: "https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf",
  visaFee: "https://disputed.ai/resources/guides/understanding-vamp-thresholds",
  mastercard: "https://www.jpmorgan.com/directdoc/mastercard-excessive-chargeback-program-guide.pdf",
  mastercardFraud: "https://www.checkout.com/docs/business-operations/manage-disputes/scheme-monitoring-programs",
  gmap: "https://paymentsandrisk.com/docs/chargebacks/reference/gmap/",
} as const;

export interface ShareRow {
  id: string;
  events: number;
  payments: number;
}
export interface Contribution extends ShareRow {
  own: number;
  /** The portfolio's ratio without this merchant, and by how much the merchant lifts it. */
  without: number;
  push: number;
}
const ratio = (events: number, payments: number) => (payments > 0 ? events / payments : 0);

/** Who lifts the portfolio's ratio, the strongest first. A merchant with few disputes for its size pulls it down. */
export function contributions(rows: readonly ShareRow[]): { ratio: number; events: number; payments: number; rows: Contribution[] } {
  const events = rows.reduce((s, r) => s + r.events, 0);
  const payments = rows.reduce((s, r) => s + r.payments, 0);
  const all = ratio(events, payments);
  return {
    ratio: all, events, payments,
    rows: rows
      .filter((r) => r.events > 0 || r.payments > 0)
      .map((r) => {
        const without = ratio(events - r.events, payments - r.payments);
        return { ...r, own: ratio(r.events, r.payments), without, push: all - without };
      })
      .sort((a, b) => b.push - a.push),
  };
}

/** The fewest merchants that, without a single dispute this month, would have kept the portfolio below a line. */
export function merchantsToFix(rows: readonly ShareRow[], line: number): number | null {
  const payments = rows.reduce((s, r) => s + r.payments, 0);
  let events = rows.reduce((s, r) => s + r.events, 0);
  if (ratio(events, payments) < line) return 0;
  let n = 0;
  for (const r of [...rows].sort((a, b) => b.events - a.events)) {
    events -= r.events;
    n++;
    if (ratio(events, payments) < line) return n;
  }
  return null;
}

/** Mastercard's fines by month above the line, in euros or dollars: the first tier, and the higher one. */
export const FINE_STEPS = [
  { from: 1, to: 1, ecm: 0, high: 0 },
  { from: 2, to: 2, ecm: 1_000, high: 1_000 },
  { from: 3, to: 3, ecm: 1_000, high: 2_000 },
  { from: 4, to: 6, ecm: 5_000, high: 10_000 },
  { from: 7, to: 11, ecm: 25_000, high: 50_000 },
  { from: 12, to: 18, ecm: 50_000, high: 100_000 },
  { from: 19, to: Infinity, ecm: 100_000, high: 200_000 },
] as const;
export type Tier = "ecm" | "high";
/** One month's bill. In the higher tier, every chargeback above 300 costs extra from the fourth month. */
export function monthFine(month: number, tier: Tier, chargebacks: number): number {
  const step = FINE_STEPS.find((s) => month >= s.from && month <= s.to);
  const r = PROGRAMMES.recovery;
  const extra = tier === "high" && month >= r.fromMonth ? Math.max(0, chargebacks - r.above) * r.perChargeback : 0;
  return (step?.[tier] ?? 0) + extra;
}
export const totalFines = (months: number, tier: Tier, chargebacks: number): number => Array.from({ length: Math.max(0, months) }, (_, i) => monthFine(i + 1, tier, chargebacks)).reduce((s, x) => s + x, 0);
