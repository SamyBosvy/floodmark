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
  /** Decisions that would have prevented the uncovered loss. */
  preventions: Array<
    | { kind: "reserve"; amount: number }
    | { kind: "payout_delay"; days: number }
    | { kind: "limit"; monthlySalesLimit: number }
  >;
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

  const preventions: DrillResult["preventions"] = [];
  if (exposure.uncovered > 0) {
    preventions.push({ kind: "reserve", amount: Math.max(exposure.targetReserve, 0) });
    if (scen.avgDailyPayout > 0) {
      preventions.push({ kind: "payout_delay", days: Math.min(60, Math.ceil(exposure.uncovered / scen.avgDailyPayout)) });
    }
    if (exposure.futureDelivery > 0 && scen.shareDeliveredLater > 0 && scen.avgDaysToDelivery > 0) {
      // Monthly online sales at which the future-delivery exposure equals the reserve held.
      const dailyCap = exposure.reserveHeld / (scen.shareDeliveredLater * scen.avgDaysToDelivery);
      preventions.push({ kind: "limit", monthlySalesLimit: Math.max(0, Math.floor((dailyCap * 30) / 100) * 100) });
    }
  }

  return {
    scenario,
    exposure,
    waiting,
    waitingCustomers: waiting.reduce((s, b) => s + b.customers, 0),
    reserveCovers: Math.min(exposure.reserveHeld, exposure.ead),
    northwindPays: exposure.uncovered,
    preventions,
  };
}
