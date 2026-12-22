import type { Band, Thresholds } from "./types";

export const DEFAULT_THRESHOLDS: Thresholds = {
  coverage: { A: 0, B: 0.1, C: 0.25, D: 0.5, E: 0.8 },
  pd: { A: 0.005, B: 0.015, C: 0.04, D: 0.1, E: 0.25 },
  lgdFloor: 0.1,
  snapshotMaxAgeDays: 7,
  visaMerchantRatio: 0.015,
  visaMinEvents: 1500,
  visaPortfolioLine1: 0.005,
  visaPortfolioLine2: 0.007,
  mcRatio: 0.015,
  mcMinChargebacks: 100,
  nwWatch: 0.0065,
  nwAct: 0.009,
  nwMinEvents: 3,
  cardTestingMultiple: 5,
  cardTestingMinFailed: 20,
  disputeDueRedDays: 2,
  healthHigh: 70,
  drillDeliveryStopDays: 30,
  drillCardTestingShare: 0.1,
  drillHolidayMultiplier: 1.8,
};

/** Settings rows are stored as key/value; this maps them onto the Thresholds shape. */
export const SETTING_KEYS = {
  coverage_a: (t: Thresholds, v: number) => (t.coverage.A = v),
  coverage_b: (t: Thresholds, v: number) => (t.coverage.B = v),
  coverage_c: (t: Thresholds, v: number) => (t.coverage.C = v),
  coverage_d: (t: Thresholds, v: number) => (t.coverage.D = v),
  coverage_e: (t: Thresholds, v: number) => (t.coverage.E = v),
  pd_a: (t: Thresholds, v: number) => (t.pd.A = v),
  pd_b: (t: Thresholds, v: number) => (t.pd.B = v),
  pd_c: (t: Thresholds, v: number) => (t.pd.C = v),
  pd_d: (t: Thresholds, v: number) => (t.pd.D = v),
  pd_e: (t: Thresholds, v: number) => (t.pd.E = v),
  lgd_floor: (t: Thresholds, v: number) => (t.lgdFloor = v),
  snapshot_max_age_days: (t: Thresholds, v: number) => (t.snapshotMaxAgeDays = v),
  visa_merchant_ratio: (t: Thresholds, v: number) => (t.visaMerchantRatio = v),
  visa_min_events: (t: Thresholds, v: number) => (t.visaMinEvents = v),
  visa_portfolio_line_1: (t: Thresholds, v: number) => (t.visaPortfolioLine1 = v),
  visa_portfolio_line_2: (t: Thresholds, v: number) => (t.visaPortfolioLine2 = v),
  mc_ratio: (t: Thresholds, v: number) => (t.mcRatio = v),
  mc_min_chargebacks: (t: Thresholds, v: number) => (t.mcMinChargebacks = v),
  nw_watch: (t: Thresholds, v: number) => (t.nwWatch = v),
  nw_act: (t: Thresholds, v: number) => (t.nwAct = v),
  nw_min_events: (t: Thresholds, v: number) => (t.nwMinEvents = v),
  card_testing_multiple: (t: Thresholds, v: number) => (t.cardTestingMultiple = v),
  card_testing_min_failed: (t: Thresholds, v: number) => (t.cardTestingMinFailed = v),
  dispute_due_red_days: (t: Thresholds, v: number) => (t.disputeDueRedDays = v),
  health_high: (t: Thresholds, v: number) => (t.healthHigh = v),
  drill_delivery_stop_days: (t: Thresholds, v: number) => (t.drillDeliveryStopDays = v),
  drill_card_testing_share: (t: Thresholds, v: number) => (t.drillCardTestingShare = v),
  drill_holiday_multiplier: (t: Thresholds, v: number) => (t.drillHolidayMultiplier = v),
} as const;

export type SettingKey = keyof typeof SETTING_KEYS;

export function thresholdsFromSettings(
  rows: ReadonlyArray<{ key: string; value: number }>,
): Thresholds {
  const t: Thresholds = {
    ...DEFAULT_THRESHOLDS,
    coverage: { ...DEFAULT_THRESHOLDS.coverage },
    pd: { ...DEFAULT_THRESHOLDS.pd },
  };
  for (const row of rows) {
    const apply = (SETTING_KEYS as Record<string, ((t: Thresholds, v: number) => number) | undefined>)[
      row.key
    ];
    if (apply && Number.isFinite(row.value)) apply(t, row.value);
  }
  return t;
}

export function pdForBand(band: Band, t: Thresholds = DEFAULT_THRESHOLDS): number {
  return t.pd[band];
}
export function coverageForBand(band: Band, t: Thresholds = DEFAULT_THRESHOLDS): number {
  return t.coverage[band];
}
