import { computeExposure, type ExposureInputs, type ExposureResult } from "./exposure";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Thresholds } from "./types";

export type Scenario = "fails_today" | "deliveries_stop" | "card_testing" | "holiday_spike";
export const SCENARIOS: readonly Scenario[] = ["fails_today", "deliveries_stop", "card_testing", "holiday_spike"];

/** What a scenario does to a merchant. The named scenarios are fixed shocks; a custom one is set by hand. */
export interface Shock {
  /** Change in online sales: 0.2 is 20% more. */
  sales: number;
  /** Change in refunds. */
  refunds: number;
  /** Days by which deliveries slip. */
  slipDays: number;
  /** Fraud chargebacks that arrive, as a share of 30-day online sales. None is won. */
  fraud: number;
}
export const NO_SHOCK: Shock = { sales: 0, refunds: 0, slipDays: 0, fraud: 0 };
/** How far each part can be moved, as whole percentages or days. */
export const SHOCK_LIMITS = {
  sales: { min: -80, max: 200, step: 5 },
  refunds: { min: -80, max: 400, step: 10 },
  slipDays: { min: 0, max: 90, step: 1 },
  fraud: { min: 0, max: 50, step: 1 },
} as const satisfies Record<keyof Shock, { min: number; max: number; step: number }>;
const SHOCK_KEYS = ["sales", "refunds", "slipDays", "fraud"] as const;

/** A shock as it stands in a link, such as "20_50_15_5". */
export const shockToText = (s: Shock): string => SHOCK_KEYS.map((k) => Math.round(k === "slipDays" ? s[k] : s[k] * 100)).join("_");
/** Reads it back. Anything that is not a number counts as no change, and nothing goes past the limits. */
export function shockFromText(text: string | undefined): Shock {
  const parts = (text ?? "").split("_");
  const out = { ...NO_SHOCK };
  SHOCK_KEYS.forEach((k, i) => {
    const n = parts[i]?.trim() ? Number(parts[i]) : 0;
    const { min, max } = SHOCK_LIMITS[k];
    const whole = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : 0;
    out[k] = k === "slipDays" ? whole : whole / 100;
  });
  return out;
}
export const isShocked = (s: Shock): boolean => SHOCK_KEYS.some((k) => s[k] !== 0);

export interface DeliveryBucket {
  /** Deliveries due from this day ahead (inclusive). */
  fromDay: number;
  toDay: number;
  value: number;
  customers: number;
}

export interface DrillResult {
  exposure: ExposureResult;
  /** Value of orders customers have paid for and not yet received, by week of delivery. */
  waiting: DeliveryBucket[];
  waitingCustomers: number;
  reserveCovers: number;
  northwindPays: number;
  /** Decisions that would have prevented or reduced the uncovered loss, each with what it still leaves uncovered. */
  preventions: Prevention[];
}

export type Prevention = { uncoveredAfter: number } & (
  | { kind: "full_reserve"; amount: number }
  | { kind: "band_reserve"; amount: number }
  | { kind: "payout_delay"; days: number }
  | { kind: "limit"; monthlySalesLimit: number }
);

/** Longest payout delay the drill suggests, in days. */
const MAX_DELAY_DAYS = 60;
const roundUp100 = (x: number) => Math.ceil(x / 100) * 100;

/**
 * What could have been decided before the scenario, and the loss each option still leaves.
 * An option that changes nothing (a band target at or below the reserve held) is left out, and a sales
 * limit is only offered when it closes the gap alone: it cannot reduce chargebacks, refunds or a negative balance.
 */
export function drillPreventions(scen: DrillInputs, exposure: ExposureResult): Prevention[] {
  if (exposure.uncovered <= 0) return [];
  const { ead, reserveHeld, uncovered, targetReserve, futureDelivery } = exposure;
  const left = (reserve: number) => Math.max(0, ead - reserve);
  const out: Prevention[] = [];

  const full = roundUp100(ead);
  out.push({ kind: "full_reserve", amount: full, uncoveredAfter: left(full) });

  if (scen.avgDailyPayout > 0) {
    const days = Math.min(MAX_DELAY_DAYS, Math.ceil(uncovered / scen.avgDailyPayout));
    out.push({ kind: "payout_delay", days, uncoveredAfter: Math.max(0, uncovered - days * scen.avgDailyPayout) });
  }

  // Room left in the reserve for future deliveries once the other parts of the exposure are counted.
  const room = reserveHeld - (ead - futureDelivery);
  if (futureDelivery > 0 && room > 0) {
    const dailyCap = room / (scen.shareDeliveredLater * scen.avgDaysToDelivery);
    const monthlySalesLimit = Math.floor((dailyCap * 30) / 100) * 100;
    if (monthlySalesLimit > 0) out.push({ kind: "limit", monthlySalesLimit, uncoveredAfter: 0 });
  }

  const band = Math.round(targetReserve / 100) * 100;
  if (band > reserveHeld && band < full) out.push({ kind: "band_reserve", amount: band, uncoveredAfter: left(band) });
  return out;
}

/** Where the water and the wall would stand with that decision in place. A limit lowers the water; the others raise the wall. */
export function preventionOutcome(x: Prevention, e: Pick<ExposureResult, "ead" | "reserveHeld">, avgDailyPayout: number): { exposure: number; reserve: number } {
  if (x.kind === "limit") return { exposure: Math.min(e.ead, e.reserveHeld), reserve: e.reserveHeld };
  return { exposure: e.ead, reserve: x.kind === "payout_delay" ? e.reserveHeld + x.days * avgDailyPayout : x.amount };
}

export interface DrillInputs extends ExposureInputs {
  /** Average online order value, to estimate how many customers are waiting. */
  avgOnlineTicket: number;
  /** Average daily card payout, to size a payout delay. */
  avgDailyPayout: number;
}

/**
 * What each named scenario does. Nothing is saved.
 * - fails_today: the exposure as it stands.
 * - deliveries_stop: deliveries slip by 30 days while sales continue.
 * - card_testing: fraud chargebacks equal to 10% of 30-day online sales are added (Northwind assumption).
 * - holiday_spike: online sales and refunds rise by 80% (Northwind assumption).
 */
export function shockOf(s: Scenario, t: Thresholds = DEFAULT_THRESHOLDS): Shock {
  if (s === "deliveries_stop") return { ...NO_SHOCK, slipDays: t.drillDeliveryStopDays };
  if (s === "card_testing") return { ...NO_SHOCK, fraud: t.drillCardTestingShare };
  if (s === "holiday_spike") return { ...NO_SHOCK, sales: t.drillHolidayMultiplier - 1, refunds: t.drillHolidayMultiplier - 1 };
  return NO_SHOCK;
}

/** The merchant's numbers after a shock. Fraud is counted on the online sales the shock leaves. */
export function scenarioInputs(i: DrillInputs, s: Scenario | Shock, t: Thresholds = DEFAULT_THRESHOLDS): DrillInputs {
  const x = typeof s === "string" ? shockOf(s, t) : s;
  const online = i.avgDailyOnlineSales30 * (1 + x.sales);
  return {
    ...i,
    avgDailyOnlineSales30: online,
    sales30: i.sales30 * (1 + x.sales),
    refunds30: i.refunds30 * (1 + x.refunds),
    avgDaysToDelivery: i.avgDaysToDelivery + x.slipDays,
    disputeValue90: i.disputeValue90 + online * 30 * x.fraud,
    winRate: x.fraud > 0 ? 0 : i.winRate,
  };
}

export function runDrill(
  inputs: DrillInputs,
  scenario: Scenario | Shock,
  reserveOverride?: number,
  t: Thresholds = DEFAULT_THRESHOLDS,
): DrillResult {
  const scen = scenarioInputs(inputs, scenario, t);
  const withReserve = reserveOverride === undefined ? scen : { ...scen, reserveHeld: reserveOverride };
  const exposure = computeExposure(withReserve, t);

  const dailyUndelivered = scen.avgDailyOnlineSales30 * scen.shareDeliveredLater;
  const days = Math.round(scen.avgDaysToDelivery);
  const waiting: DeliveryBucket[] = [];
  for (let from = 1; from <= days; from += 7) {
    const to = Math.min(days, from + 6);
    const value = dailyUndelivered * (to - from + 1);
    waiting.push({
      fromDay: from,
      toDay: to,
      value,
      customers: scen.avgOnlineTicket > 0 ? Math.round(value / scen.avgOnlineTicket) : 0,
    });
  }

  return {
    exposure,
    waiting,
    waitingCustomers: waiting.reduce((s, b) => s + b.customers, 0),
    reserveCovers: Math.min(exposure.reserveHeld, exposure.ead),
    northwindPays: exposure.uncovered,
    preventions: drillPreventions(scen, exposure),
  };
}

export interface GroupDrillRow {
  id: string;
  ead: number;
  reserveHeld: number;
  /** The part of the reserve that is used. What is left over belongs to this merchant and covers nobody else. */
  covered: number;
  uncovered: number;
  /** What would stay uncovered had the merchant held its band target. */
  uncoveredAtTarget: number;
  waitingCustomers: number;
}
export interface GroupDrillResult {
  /** Largest uncovered loss first. */
  rows: GroupDrillRow[];
  ead: number;
  covered: number;
  uncovered: number;
  unusedReserve: number;
  uncoveredAtTarget: number;
  waitingCustomers: number;
}

/**
 * Several merchants fail at once. Reserves are never pooled: each one covers its own merchant only,
 * so the loss is the sum of the merchants' uncovered amounts, not total exposure minus total reserves.
 */
export function runGroupDrill(merchants: ReadonlyArray<{ id: string; inputs: DrillInputs }>, scenario: Scenario | Shock, t: Thresholds = DEFAULT_THRESHOLDS): GroupDrillResult {
  const rows = merchants.map(({ id, inputs }): GroupDrillRow => {
    const r = runDrill(inputs, scenario, undefined, t);
    const { ead, reserveHeld, uncovered, targetReserve } = r.exposure;
    return { id, ead, reserveHeld, covered: r.reserveCovers, uncovered, uncoveredAtTarget: Math.max(0, ead - Math.max(reserveHeld, targetReserve)), waitingCustomers: r.waitingCustomers };
  });
  rows.sort((a, b) => b.uncovered - a.uncovered || b.ead - a.ead);
  const sum = (pick: (r: GroupDrillRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return { rows, ead: sum((r) => r.ead), covered: sum((r) => r.covered), uncovered: sum((r) => r.uncovered), unusedReserve: sum((r) => r.reserveHeld - r.covered), uncoveredAtTarget: sum((r) => r.uncoveredAtTarget), waitingCustomers: sum((r) => r.waitingCustomers) };
}
