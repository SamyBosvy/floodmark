export type Band = "A" | "B" | "C" | "D" | "E";
export const BANDS: readonly Band[] = ["A", "B", "C", "D", "E"];

export type KycTier = "Low" | "Medium" | "High";
export type LegalForm = "company" | "sole_trader";
export type Sector =
  | "restaurants"
  | "retail"
  | "travel"
  | "events"
  | "furniture"
  | "online_courses"
  | "subscriptions"
  | "electronics"
  | "trades";

export type DisputeReason =
  | "fraud"
  | "not_received"
  | "not_as_described"
  | "cancelled_subscription"
  | "duplicate";

/** Every threshold the desk uses. Values are stored in the settings table; these are the defaults. */
export interface Thresholds {
  coverage: Record<Band, number>;
  pd: Record<Band, number>;
  lgdFloor: number;
  snapshotMaxAgeDays: number;
  visaMerchantRatio: number;
  visaMinEvents: number;
  visaPortfolioLine1: number;
  visaPortfolioLine2: number;
  mcRatio: number;
  mcMinChargebacks: number;
  nwWatch: number;
  nwAct: number;
  /** Events needed before Northwind's own warning applies. Far below Visa's minimum. */
  nwMinEvents: number;
  cardTestingMultiple: number;
  cardTestingMinFailed: number;
  disputeDueRedDays: number;
  healthHigh: number;
  drillDeliveryStopDays: number;
  drillCardTestingShare: number;
  drillHolidayMultiplier: number;
}

/** A value with its unit, so screens can print a formula with the merchant's own numbers. */
export interface Term {
  v: number;
  kind: "eur" | "pct" | "days" | "num" | "bps";
}

export interface Explained {
  /** Translation key of the formula in words. */
  formula: string;
  terms: Term[];
  result: Term;
  /** How terms are joined: "x" multiply, "+" add, "/" divide, "-" subtract. */
  op: "x" | "+" | "/" | "-";
}
