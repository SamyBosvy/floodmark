import type { Level } from "./disputes";
import type { Band } from "./types";

/**
 * Credit review: can the merchant itself pay its customers back? Bank supervisors say what a merchant file must hold and
 * that approval follows size, but set no ratios. Every line, limit and interval below is a Northwind assumption.
 */
export const ACCOUNT_BASES = ["audited", "filed", "management"] as const;
export type AccountsBasis = (typeof ACCOUNT_BASES)[number];
export interface CreditAccounts {
  yearEnd: string;
  basis: AccountsBasis;
  revenue: number;
  netProfit: number;
  cash: number;
  /** Cash included. */
  currentAssets: number;
  currentLiabilities: number;
  equity: number;
}
export const MONEY_FIELDS = ["revenue", "netProfit", "cash", "currentAssets", "currentLiabilities", "equity"] as const;

export const CREDIT_RULES = {
  /** A review is needed from this exposure, or from the lower one in bands D and E. */
  exposure: 50_000,
  exposureHighRisk: 10_000,
  /** From this exposure a committee decides instead of one Risk Lead. */
  committee: 100_000,
  quorum: 3,
  validDays: { A: 365, B: 365, C: 365, D: 180, E: 180 } as Record<Band, number>,
  oldAccountsDays: 548,
  /** Card sales a tenth above the turnover in the accounts do not add up. */
  mismatch: 1.1,
} as const;

/** Good from the first number, fair from the second, weak below it. */
export const CREDIT_LINES = { liquidity: [1.5, 1], runway: [12, 6], margin: [0.05, 0], cash: [1, 0.5] } as const;
/** Good up to the first number, fair up to the second, weak above it. */
export const EQUITY_LINES = [0.25, 1] as const;

export const CREDIT_CHECKS = ["cash", "liquidity", "runway", "margin", "equity"] as const;
export type CreditCheckKey = (typeof CREDIT_CHECKS)[number];
export interface CreditCheck {
  key: CreditCheckKey;
  /** Null when there is no ratio to show: no losses to live through, or no equity left. */
  value: number | null;
  level: Level;
}
export type CreditFlag = "old" | "unchecked" | "mismatch";
export type CreditGrade = "strong" | "fair" | "weak";

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
const above = (x: number, [good, fair]: readonly [number, number]): Level => (x >= good ? "safe" : x >= fair ? "watch" : "act");

export function accountsProblem(a: CreditAccounts, today: string): "missing" | "cash" | "date" | null {
  if (MONEY_FIELDS.some((k) => !Number.isFinite(a[k]) || Math.abs(a[k]) > 1e9) || a.revenue <= 0 || a.currentLiabilities <= 0 || a.cash < 0 || a.currentAssets < 0) return "missing";
  if (a.cash > a.currentAssets) return "cash";
  return /^\d{4}-\d{2}-\d{2}$/.test(a.yearEnd) && !Number.isNaN(Date.parse(a.yearEnd)) && a.yearEnd <= today ? null : "date";
}

export interface CreditResult {
  checks: CreditCheck[];
  flags: CreditFlag[];
  grade: CreditGrade;
}
/** `exposed` is what the reserve does not cover today: the sum the merchant would have to find itself. */
export function assessCredit(a: CreditAccounts, i: { uncovered: number; cardSalesYear: number; today: string }): CreditResult {
  const exposed = Math.max(0, i.uncovered);
  const runway = a.netProfit < 0 ? a.cash / (-a.netProfit / 12) : null;
  const equity = a.equity > 0 ? exposed / a.equity : null;
  const checks: CreditCheck[] = [
    { key: "cash", value: exposed > 0 ? a.cash / exposed : null, level: exposed > 0 ? above(a.cash / exposed, CREDIT_LINES.cash) : "safe" },
    { key: "liquidity", value: a.currentAssets / a.currentLiabilities, level: above(a.currentAssets / a.currentLiabilities, CREDIT_LINES.liquidity) },
    { key: "runway", value: runway, level: runway === null ? "safe" : above(runway, CREDIT_LINES.runway) },
    { key: "margin", value: a.netProfit / a.revenue, level: above(a.netProfit / a.revenue, CREDIT_LINES.margin) },
    { key: "equity", value: equity, level: equity === null || equity > EQUITY_LINES[1] ? "act" : equity > EQUITY_LINES[0] ? "watch" : "safe" },
  ];
  const flags: CreditFlag[] = [];
  if (days(a.yearEnd, i.today) > CREDIT_RULES.oldAccountsDays) flags.push("old");
  if (a.basis === "management") flags.push("unchecked");
  if (i.cardSalesYear > a.revenue * CREDIT_RULES.mismatch) flags.push("mismatch");
  const weak = checks.filter((c) => c.level === "act").length;
  const fair = checks.filter((c) => c.level === "watch").length;
  // Good ratios on figures nobody can rely on are not a strong result.
  const grade: CreditGrade = weak >= 2 ? "weak" : weak === 0 && fair <= 1 && flags.length === 0 ? "strong" : "fair";
  return { checks, flags, grade };
}

const NEXT: Record<Band, Band> = { A: "B", B: "C", C: "D", D: "E", E: "E" };
/**
 * The terms a result leads to. Strong: the band's own coverage. Fair: that of the next band down. Weak: all of the
 * exposure. Never less than what is already held: giving money back is a decision of its own.
 */
export function standardReserve(grade: CreditGrade, i: { band: Band; ead: number; reserveHeld: number }, coverage: Record<Band, number>): number {
  const share = grade === "weak" ? 1 : coverage[grade === "fair" ? NEXT[i.band] : i.band];
  return Math.max(Math.ceil((Math.max(0, i.ead) * share) / 100) * 100, Math.round(i.reserveHeld));
}

export const needsCredit = (band: Band, ead: number): boolean => ead >= (band === "D" || band === "E" ? CREDIT_RULES.exposureHighRisk : CREDIT_RULES.exposure);
export const creditAuthority = (ead: number): "lead" | "committee" => (ead >= CREDIT_RULES.committee ? "committee" : "lead");

export const CREDIT_CONDITIONS = ["accounts", "guarantee", "delivery", "cap"] as const;
export type CreditCondition = (typeof CREDIT_CONDITIONS)[number];
export const CREDIT_OUTCOMES = ["approved", "deferred", "declined"] as const;
export type CreditOutcome = (typeof CREDIT_OUTCOMES)[number];
/** Who sits on the committee, by function. Risk has to be there. */
export const SEATS = ["risk", "finance", "compliance", "commercial"] as const;
export type Seat = (typeof SEATS)[number];
export const quorate = (seats: readonly Seat[]): boolean => new Set(seats).size >= CREDIT_RULES.quorum && seats.includes("risk");
