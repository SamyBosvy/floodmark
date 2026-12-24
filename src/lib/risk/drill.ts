import { computeExposure, type ExposureInputs, type ExposureResult } from "./exposure";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Thresholds } from "./types";

export type Scenario = "fails_today" | "deliveries_stop" | "card_testing" | "holiday_spike";
export const SCENARIOS: readonly Scenario[] = ["fails_today", "deliveries_stop", "card_testing", "holiday_spike"];

export interface DeliveryBucket {
  /** Deliveries due from this day ahead (inclusive). */
  fromDay: number;
  toDay: number;
  value: number;
  customers: number;
}

export interface DrillResult {
  scenario: Scenario;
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
 * Applies a scenario to the merchant's numbers. Nothing is saved.
 * - fails_today: the exposure as it stands.
 * - deliveries_stop: deliveries slip by 30 days while sales continue.
 * - card_testing: fraud chargebacks equal to 10% of 30-day online sales are added (Northwind assumption).
 * - holiday_spike: online sales and refunds rise by 80% (Northwind assumption).
 */
export function scenarioInputs(i: DrillInputs, s: Scenario, t: Thresholds = DEFAULT_THRESHOLDS): DrillInputs {
  if (s === "deliveries_stop") {
    return { ...i, avgDaysToDelivery: i.avgDaysToDelivery + t.drillDeliveryStopDays, shareDeliveredLater: i.shareDeliveredLater > 0 ? i.shareDeliveredLater : 0 };
  }
  if (s === "card_testing") {
    const extra = i.avgDailyOnlineSales30 * 30 * t.drillCardTestingShare;
    return { ...i, disputeValue90: i.disputeValue90 + extra, winRate: 0 };
  }
  if (s === "holiday_spike") {
    const m = t.drillHolidayMultiplier;
    return {
      ...i,
      avgDailyOnlineSales30: i.avgDailyOnlineSales30 * m,
      sales30: i.sales30 * m,
      refunds30: i.refunds30 * m,
    };
  }
  return i;
}

export function runDrill(
  inputs: DrillInputs,
  scenario: Scenario,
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
    scenario,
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
export function runGroupDrill(merchants: ReadonlyArray<{ id: string; inputs: DrillInputs }>, scenario: Scenario, t: Thresholds = DEFAULT_THRESHOLDS): GroupDrillResult {
  const rows = merchants.map(({ id, inputs }): GroupDrillRow => {
    const r = runDrill(inputs, scenario, undefined, t);
    const { ead, reserveHeld, uncovered, targetReserve } = r.exposure;
    return { id, ead, reserveHeld, covered: r.reserveCovers, uncovered, uncoveredAtTarget: Math.max(0, ead - Math.max(reserveHeld, targetReserve)), waitingCustomers: r.waitingCustomers };
  });
  rows.sort((a, b) => b.uncovered - a.uncovered || b.ead - a.ead);
  const sum = (pick: (r: GroupDrillRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return { rows, ead: sum((r) => r.ead), covered: sum((r) => r.covered), uncovered: sum((r) => r.uncovered), unusedReserve: sum((r) => r.reserveHeld - r.covered), uncoveredAtTarget: sum((r) => r.uncoveredAtTarget), waitingCustomers: sum((r) => r.waitingCustomers) };
}
