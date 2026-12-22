import type { Band, KycTier, Sector } from "./types";

export type FactorId =
  | "tenure"
  | "sector"
  | "dispute_trend"
  | "refund_rate"
  | "sales_spike"
  | "negative_days"
  | "delivery_days"
  | "kyc_tier";

export const FACTOR_IDS: readonly FactorId[] = [
  "tenure",
  "sector",
  "dispute_trend",
  "refund_rate",
  "sales_spike",
  "negative_days",
  "delivery_days",
  "kyc_tier",
];

export type Points = Record<FactorId, number>;

/** A numeric factor is read against bins: the first bin whose `below` is above the value gives the points. */
interface Bin {
  below: number;
  points: number;
}

/** Tenure is the only factor where a higher value means fewer points. */
const TENURE_BINS: Bin[] = [
  { below: 3, points: 20 },
  { below: 6, points: 16 },
  { below: 12, points: 12 },
  { below: 24, points: 8 },
  { below: 48, points: 4 },
  { below: Infinity, points: 0 },
];
const DISPUTE_BINS: Bin[] = [
  { below: 0.002, points: 0 },
  { below: 0.004, points: 4 },
  { below: 0.0065, points: 8 },
  { below: 0.009, points: 12 },
  { below: 0.015, points: 16 },
  { below: Infinity, points: 20 },
];
const REFUND_BINS: Bin[] = [
  { below: 0.02, points: 0 },
  { below: 0.05, points: 5 },
  { below: 0.08, points: 10 },
  { below: 0.12, points: 15 },
  { below: Infinity, points: 20 },
];
const SPIKE_BINS: Bin[] = [
  { below: 1.25, points: 0 },
  { below: 1.5, points: 5 },
  { below: 2, points: 10 },
  { below: 3, points: 15 },
  { below: Infinity, points: 20 },
];
const NEGATIVE_BINS: Bin[] = [
  { below: 1, points: 0 },
  { below: 3, points: 5 },
  { below: 6, points: 10 },
  { below: 11, points: 15 },
  { below: Infinity, points: 20 },
];
const DELIVERY_BINS: Bin[] = [
  { below: 1, points: 0 },
  { below: 4, points: 4 },
  { below: 8, points: 8 },
  { below: 15, points: 12 },
  { below: 31, points: 16 },
  { below: Infinity, points: 20 },
];

export const SECTOR_POINTS: Record<Sector, number> = {
  travel: 20,
  events: 20,
  furniture: 16,
  online_courses: 12,
  subscriptions: 12,
  electronics: 12,
  retail: 6,
  trades: 6,
  restaurants: 2,
};
export const KYC_POINTS: Record<KycTier, number> = { Low: 0, Medium: 10, High: 20 };

export const SCORE_BINS: Record<
  Exclude<FactorId, "sector" | "kyc_tier">,
  { bins: Bin[]; unit: "months" | "pct" | "ratio" | "days" }
> = {
  tenure: { bins: TENURE_BINS, unit: "months" },
  dispute_trend: { bins: DISPUTE_BINS, unit: "pct" },
  refund_rate: { bins: REFUND_BINS, unit: "pct" },
  sales_spike: { bins: SPIKE_BINS, unit: "ratio" },
  negative_days: { bins: NEGATIVE_BINS, unit: "days" },
  delivery_days: { bins: DELIVERY_BINS, unit: "days" },
};

function binPoints(bins: Bin[], value: number): number {
  for (const b of bins) if (value < b.below) return b.points;
  return bins[bins.length - 1]?.points ?? 0;
}

export interface ScoreInputs {
  monthsAsCustomer: number;
  sector: Sector;
  /** Disputes divided by online card payments, last 30 days. */
  disputeRatio30: number;
  /** Same ratio over the 60 days before that. */
  disputeRatioPrior60: number;
  refundRate30: number;
  /** Average daily sales, last 14 days, divided by the average of the 30 days before. */
  salesSpikeRatio: number;
  negativeBalanceDays90: number;
  avgDaysToDelivery: number;
  kycTier: KycTier;
}

/** Dispute trend adds 4 points when the ratio is at least 0.2% and more than 1.5 times the earlier level. */
export function disputeTrendPoints(ratio30: number, ratioPrior60: number): number {
  const base = binPoints(DISPUTE_BINS, ratio30);
  const rising = ratio30 >= 0.002 && ratio30 > 1.5 * ratioPrior60;
  return Math.min(20, base + (rising ? 4 : 0));
}

export function scorePoints(i: ScoreInputs): Points {
  return {
    tenure: binPoints(TENURE_BINS, i.monthsAsCustomer),
    sector: SECTOR_POINTS[i.sector],
    dispute_trend: disputeTrendPoints(i.disputeRatio30, i.disputeRatioPrior60),
    refund_rate: binPoints(REFUND_BINS, i.refundRate30),
    sales_spike: binPoints(SPIKE_BINS, i.salesSpikeRatio),
    negative_days: binPoints(NEGATIVE_BINS, i.negativeBalanceDays90),
    delivery_days: binPoints(DELIVERY_BINS, i.avgDaysToDelivery),
    kyc_tier: KYC_POINTS[i.kycTier],
  };
}

export function totalPoints(p: Points): number {
  return FACTOR_IDS.reduce((s, f) => s + p[f], 0);
}

/** Bands by total: A 0-32, B 33-64, C 65-96, D 97-128, E 129-160. */
export const BAND_RANGES: Record<Band, { min: number; max: number }> = {
  A: { min: 0, max: 32 },
  B: { min: 33, max: 64 },
  C: { min: 65, max: 96 },
  D: { min: 97, max: 128 },
  E: { min: 129, max: 160 },
};

export function bandForTotal(total: number): Band {
  if (total <= 32) return "A";
  if (total <= 64) return "B";
  if (total <= 96) return "C";
  if (total <= 128) return "D";
  return "E";
}

/** Point levels a factor can take, lowest first. */
export function factorLevels(f: FactorId): number[] {
  let levels: number[];
  if (f === "sector") levels = Object.values(SECTOR_POINTS);
  else if (f === "kyc_tier") levels = Object.values(KYC_POINTS);
  else if (f === "dispute_trend") levels = [0, 4, 8, 12, 16, 20];
  else levels = SCORE_BINS[f].bins.map((b) => b.points);
  return Array.from(new Set(levels)).sort((a, b) => a - b);
}

/** What a factor must look like to earn at most `points`. Used to explain a change in plain words. */
export function levelCondition(
  f: Exclude<FactorId, "sector" | "kyc_tier">,
  points: number,
): { direction: "below" | "atLeast"; value: number; unit: "months" | "pct" | "ratio" | "days" } | null {
  const { bins, unit } = SCORE_BINS[f];
  if (f === "tenure") {
    // Fewer points need a longer tenure: find the bin just above the target points.
    const idx = bins.findIndex((b) => b.points <= points);
    if (idx <= 0) return null;
    const prev = bins[idx - 1];
    return prev ? { direction: "atLeast", value: prev.below, unit } : null;
  }
  const bin = [...bins].reverse().find((b) => b.points <= points);
  return bin && Number.isFinite(bin.below) ? { direction: "below", value: bin.below, unit } : null;
}

export interface BandMove {
  /** Band the merchant would move to. */
  toBand: Band;
  /** Points to remove to get there. */
  pointsNeeded: number;
  changes: Array<{ factor: FactorId; from: number; to: number }>;
  /** False when a factor a merchant cannot change (sector, tenure) is involved. */
  actionable: boolean;
}

const FIXED_FACTORS: ReadonlySet<FactorId> = new Set<FactorId>(["sector", "tenure"]);

/**
 * The smallest change that would move the merchant down one band.
 * Prefers a single factor the merchant can act on, then the smallest total reduction.
 */
export function smallestChangeToLowerBand(p: Points): BandMove | null {
  const total = totalPoints(p);
  const band = bandForTotal(total);
  if (band === "A") return null;
  const target = BAND_RANGES[band].min - 1;
  const needed = total - target;
  const toBand = bandForTotal(target);

  type Step = { factor: FactorId; from: number; to: number; cut: number };
  const steps: Step[] = [];
  for (const f of FACTOR_IDS) {
    for (const level of factorLevels(f)) {
      if (level < p[f]) steps.push({ factor: f, from: p[f], to: level, cut: p[f] - level });
    }
  }
  const rank = (changes: Step[]) => {
    const fixed = changes.some((c) => FIXED_FACTORS.has(c.factor)) ? 1 : 0;
    const cut = changes.reduce((s, c) => s + c.cut, 0);
    return fixed * 10000 + changes.length * 1000 + cut;
  };
  let best: Step[] | null = null;
  const consider = (changes: Step[]) => {
    if (changes.reduce((s, c) => s + c.cut, 0) < needed) return;
    if (!best || rank(changes) < rank(best)) best = changes;
  };
  for (const s of steps) consider([s]);
  for (let a = 0; a < steps.length; a++) {
    for (let b = a + 1; b < steps.length; b++) {
      const sa = steps[a];
      const sb = steps[b];
      if (sa && sb && sa.factor !== sb.factor) consider([sa, sb]);
    }
  }
  if (!best) return null;
  const chosen: Step[] = best;
  return {
    toBand,
    pointsNeeded: needed,
    changes: chosen.map(({ factor, from, to }) => ({ factor, from, to })),
    actionable: !chosen.some((c) => FIXED_FACTORS.has(c.factor)),
  };
}

/** Factors sorted for display: biggest contribution first. */
export function sortedFactors(p: Points): Array<{ factor: FactorId; points: number }> {
  return FACTOR_IDS.map((factor) => ({ factor, points: p[factor] })).sort((a, b) => b.points - a.points);
}
