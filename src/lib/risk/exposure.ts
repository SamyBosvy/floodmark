import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Band, Explained, Thresholds } from "./types";

/** Future-delivery exposure = average daily online sales (30 days) x share delivered later x average days to delivery. */
export function futureDeliveryExposure(
  avgDailyOnlineSales: number,
  shareDeliveredLater: number,
  avgDaysToDelivery: number,
): number {
  return Math.max(0, avgDailyOnlineSales) * clamp01(shareDeliveredLater) * Math.max(0, avgDaysToDelivery);
}

/** Expected chargebacks = 90-day card sales x 90-day dispute rate by value x (1 - win rate). */
export function expectedChargebacks(cardSales90: number, disputeRateByValue: number, winRate: number): number {
  return Math.max(0, cardSales90) * Math.max(0, disputeRateByValue) * (1 - clamp01(winRate));
}

/** Refund exposure = 30-day sales x refund rate. */
export function refundExposure(sales30: number, refundRate: number): number {
  return Math.max(0, sales30) * Math.max(0, refundRate);
}

/** Total exposure (EAD) = future delivery + expected chargebacks + refund exposure + negative balance. */
export function totalExposure(parts: {
  futureDelivery: number;
  expectedChargebacks: number;
  refund: number;
  negativeBalance: number;
}): number {
  return parts.futureDelivery + parts.expectedChargebacks + parts.refund + Math.max(0, parts.negativeBalance);
}

/** Uncovered = max(0, EAD - reserve held). */
export function uncovered(ead: number, reserveHeld: number): number {
  return Math.max(0, ead - Math.max(0, reserveHeld));
}

/** LGD = uncovered / EAD, never below the floor (10%, a Northwind assumption). */
export function lgd(uncoveredAmount: number, ead: number, floor: number = DEFAULT_THRESHOLDS.lgdFloor): number {
  if (ead <= 0) return floor;
  return Math.max(floor, uncoveredAmount / ead);
}

/** Expected loss = PD x LGD x EAD. */
export function expectedLoss(pd: number, lgdValue: number, ead: number): number {
  return pd * lgdValue * ead;
}

/** Target reserve = EAD x coverage target for the band. */
export function targetReserve(ead: number, coverage: number): number {
  return Math.max(0, ead) * coverage;
}

/** Fraud basis points = fraud-reported value / sales value x 10,000. */
export function fraudBasisPoints(fraudValue: number, salesValue: number): number {
  if (salesValue <= 0) return 0;
  return (fraudValue / salesValue) * 10000;
}

/** Month-end projection = count so far / days elapsed x days in the month. */
export function monthEndProjection(countSoFar: number, daysElapsed: number, daysInMonth: number): number | null {
  if (daysElapsed <= 0) return null;
  return (countSoFar / daysElapsed) * daysInMonth;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/** The numbers the exposure formulas need for one merchant, read from the database. */
export interface ExposureInputs {
  avgDailyOnlineSales30: number;
  shareDeliveredLater: number;
  avgDaysToDelivery: number;
  cardSales90: number;
  disputeValue90: number;
  winRate: number;
  sales30: number;
  refunds30: number;
  negativeBalance: number;
  reserveHeld: number;
  band: Band;
}

export interface ExposureResult {
  futureDelivery: number;
  expectedChargebacks: number;
  refund: number;
  negativeBalance: number;
  ead: number;
  reserveHeld: number;
  uncovered: number;
  /** Share of the exposure the reserve covers, 0..1. */
  coveredShare: number;
  lgd: number;
  pd: number;
  expectedLoss: number;
  coverage: number;
  targetReserve: number;
  disputeRateByValue: number;
  refundRate: number;
  explain: {
    futureDelivery: Explained;
    expectedChargebacks: Explained;
    refund: Explained;
    ead: Explained;
    uncovered: Explained;
    lgd: Explained;
    expectedLoss: Explained;
    targetReserve: Explained;
  };
}

export function computeExposure(i: ExposureInputs, t: Thresholds = DEFAULT_THRESHOLDS): ExposureResult {
  const disputeRateByValue = i.cardSales90 > 0 ? i.disputeValue90 / i.cardSales90 : 0;
  const refundRate = i.sales30 > 0 ? i.refunds30 / i.sales30 : 0;
  const fd = futureDeliveryExposure(i.avgDailyOnlineSales30, i.shareDeliveredLater, i.avgDaysToDelivery);
  const cb = expectedChargebacks(i.cardSales90, disputeRateByValue, i.winRate);
  const rf = refundExposure(i.sales30, refundRate);
  const nb = Math.max(0, i.negativeBalance);
  const ead = totalExposure({ futureDelivery: fd, expectedChargebacks: cb, refund: rf, negativeBalance: nb });
  const reserveHeld = Math.max(0, i.reserveHeld);
  const unc = uncovered(ead, reserveHeld);
  const l = lgd(unc, ead, t.lgdFloor);
  const pd = t.pd[i.band];
  const el = expectedLoss(pd, l, ead);
  const coverage = t.coverage[i.band];
  const target = targetReserve(ead, coverage);
  return {
    futureDelivery: fd,
    expectedChargebacks: cb,
    refund: rf,
    negativeBalance: nb,
    ead,
    reserveHeld,
    uncovered: unc,
    coveredShare: ead > 0 ? Math.min(1, reserveHeld / ead) : 1,
    lgd: l,
    pd,
    expectedLoss: el,
    coverage,
    targetReserve: target,
    disputeRateByValue,
    refundRate,
    explain: {
      futureDelivery: {
        formula: "formula.futureDelivery",
        op: "x",
        terms: [
          { v: i.avgDailyOnlineSales30, kind: "eur" },
          { v: i.shareDeliveredLater, kind: "pct" },
          { v: i.avgDaysToDelivery, kind: "days" },
        ],
        result: { v: fd, kind: "eur" },
      },
      expectedChargebacks: {
        formula: "formula.expectedChargebacks",
        op: "x",
        terms: [
          { v: i.cardSales90, kind: "eur" },
          { v: disputeRateByValue, kind: "pct" },
          { v: 1 - Math.min(1, Math.max(0, i.winRate)), kind: "pct" },
        ],
        result: { v: cb, kind: "eur" },
      },
      refund: {
        formula: "formula.refund",
        op: "x",
        terms: [
          { v: i.sales30, kind: "eur" },
          { v: refundRate, kind: "pct" },
        ],
        result: { v: rf, kind: "eur" },
      },
      ead: {
        formula: "formula.ead",
        op: "+",
        terms: [
          { v: fd, kind: "eur" },
          { v: cb, kind: "eur" },
          { v: rf, kind: "eur" },
          { v: nb, kind: "eur" },
        ],
        result: { v: ead, kind: "eur" },
      },
      uncovered: {
        formula: "formula.uncovered",
        op: "-",
        terms: [
          { v: ead, kind: "eur" },
          { v: reserveHeld, kind: "eur" },
        ],
        result: { v: unc, kind: "eur" },
      },
      lgd: {
        formula: "formula.lgd",
        op: "/",
        terms: [
          { v: unc, kind: "eur" },
          { v: ead, kind: "eur" },
        ],
        result: { v: l, kind: "pct" },
      },
      expectedLoss: {
        formula: "formula.expectedLoss",
        op: "x",
        terms: [
          { v: pd, kind: "pct" },
          { v: l, kind: "pct" },
          { v: ead, kind: "eur" },
        ],
        result: { v: el, kind: "eur" },
      },
      targetReserve: {
        formula: "formula.targetReserve",
        op: "x",
        terms: [
          { v: ead, kind: "eur" },
          { v: coverage, kind: "pct" },
        ],
        result: { v: target, kind: "eur" },
      },
    },
  };
}

export interface PortfolioTotals {
  ead: number;
  reserveHeld: number;
  uncovered: number;
  expectedLoss: number;
}

export function portfolioTotals(results: ReadonlyArray<ExposureResult>): PortfolioTotals {
  return results.reduce<PortfolioTotals>(
    (acc, r) => ({
      ead: acc.ead + r.ead,
      reserveHeld: acc.reserveHeld + r.reserveHeld,
      uncovered: acc.uncovered + r.uncovered,
      expectedLoss: acc.expectedLoss + r.expectedLoss,
    }),
    { ead: 0, reserveHeld: 0, uncovered: 0, expectedLoss: 0 },
  );
}
