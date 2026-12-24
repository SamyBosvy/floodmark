import {
  cardTestingAlert,
  computeExposure,
  fraudBasisPoints,
  monitorRow,
  portfolioLevel,
  portfolioTotals,
  MIN_DECIDED_FOR_OWN_WIN_RATE,
  thresholdsFromSettings,
  visaRatio,
  type Band,
  type DrillInputs,
  type ExposureInputs,
  type ExposureResult,
  type Level,
  type MonitorRow,
  type PayoutInputs,
  type PortfolioTotals,
  type Thresholds,
} from "@/lib/risk";
import type { MerchantRow, MetricsRow, ReserveRow, ScoreRow, SettingRow } from "./types";

export interface MerchantView {
  m: MerchantRow;
  metrics: MetricsRow;
  reserve: ReserveRow | null;
  score: ScoreRow | null;
  scoreHistory: ScoreRow[];
  band: Band;
  inputs: ExposureInputs;
  exposure: ExposureResult;
  payout: PayoutInputs;
  drill: DrillInputs;
  winRate: number;
  winRateOwn: boolean;
  ratio12: number;
  monitor: MonitorRow;
  fraudBps: number;
  cardTesting: { alert: boolean; failed: number; day: string | null; avg: number; multiple: number };
}
export interface Portfolio {
  workspaceId: string;
  today: string;
  thresholds: Thresholds;
  settings: SettingRow[];
  merchants: MerchantView[];
  active: MerchantView[];
  totals: PortfolioTotals;
  winRate: number;
  month: { start: string; daysElapsed: number; daysInMonth: number };
  visa: { events: number; payments: number; ratio: number; level: Level };
  lastLoadedAt: string | null;
}
export interface PortfolioRaw {
  workspaceId: string;
  today: string;
  merchants: MerchantRow[];
  metrics: MetricsRow[];
  reserves: ReserveRow[];
  scores: ScoreRow[];
  settings: SettingRow[];
}

const EMPTY_METRICS: Omit<MetricsRow, "merchant_id"> = {
  online_sales_30: 0, online_count_30: 0, share_later: 0, days_to_delivery: 0, card_sales_90: 0, card_sales_30: 0, card_refunds_30: 0,
  sales_30: 0, refunds_30: 0, sales_14: 0, sales_prior_30: 0, online_count_prior_60: 0, online_count_mtd: 0, online_sales_mtd: 0,
  card_count_last_month: 0, online_count_12m: 0, failed_peak: 0, failed_peak_day: null, failed_avg_30: 0, dispute_value_90: 0,
  disputes_won: 0, disputes_lost: 0, disputes_30: 0, disputes_prior_60: 0, visa_fraud_mtd: 0, visa_disputes_mtd: 0, mc_chargebacks_mtd: 0,
  fraud_value_mtd: 0, disputes_12m: 0, open_disputes: 0, visa_online_mtd: 0, mc_payments_last_month: 0, last_day: null, last_loaded_at: null,
};

/** The month the monitor reads: the month of the latest data day (yesterday). */
export function monitorMonth(today: string) {
  const last = new Date(`${today}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 1);
  const y = last.getUTCFullYear();
  const mo = last.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10),
    daysElapsed: last.getUTCDate(),
    daysInMonth: new Date(Date.UTC(y, mo + 1, 0)).getUTCDate(),
  };
}

/** Turns database rows into the figures the screens show. All formulas come from src/lib/risk. */
export function buildPortfolio(raw: PortfolioRaw): Portfolio {
  const thresholds = thresholdsFromSettings(raw.settings);
  const month = monitorMonth(raw.today);
  const metricsById = new Map(raw.metrics.map((x) => [x.merchant_id, x]));
  const reserveById = new Map(raw.reserves.map((x) => [x.merchant_id, x]));
  const scoresById = new Map<string, ScoreRow[]>();
  for (const s of raw.scores) {
    const list = scoresById.get(s.merchant_id) ?? [];
    list.push(s);
    scoresById.set(s.merchant_id, list);
  }
  let won = 0;
  let lost = 0;
  for (const x of raw.metrics) {
    won += x.disputes_won;
    lost += x.disputes_lost;
  }
  const winRatePortfolio = won + lost > 0 ? won / (won + lost) : 0;

  const merchants: MerchantView[] = raw.merchants.map((m) => {
    const metrics = metricsById.get(m.id) ?? { merchant_id: m.id, ...EMPTY_METRICS };
    const reserve = reserveById.get(m.id) ?? null;
    const scoreHistory = (scoresById.get(m.id) ?? []).sort((a, b) => b.scored_on.localeCompare(a.scored_on) || b.id.localeCompare(a.id));
    const score = scoreHistory[0] ?? null;
    const band: Band = score?.override_band ?? score?.band ?? "C";
    const decided = metrics.disputes_won + metrics.disputes_lost;
    const winRateOwn = decided >= MIN_DECIDED_FOR_OWN_WIN_RATE;
    const winRate = winRateOwn ? metrics.disputes_won / decided : winRatePortfolio;
    const inputs: ExposureInputs = {
      avgDailyOnlineSales30: metrics.online_sales_30 / 30,
      shareDeliveredLater: metrics.share_later,
      avgDaysToDelivery: metrics.days_to_delivery,
      cardSales90: metrics.card_sales_90,
      disputeValue90: metrics.dispute_value_90,
      winRate,
      sales30: metrics.sales_30,
      refunds30: metrics.refunds_30,
      negativeBalance: m.negative_balance,
      reserveHeld: reserve?.balance ?? 0,
      band,
    };
    const payout: PayoutInputs = { avgDailyCardSales30: metrics.card_sales_30 / 30, avgDailyRefunds30: metrics.card_refunds_30 / 30, payoutDelayDays: reserve?.payout_delay_days ?? 0 };
    const mon = monitorRow(
      {
        visaFraudReports: metrics.visa_fraud_mtd,
        visaDisputes: metrics.visa_disputes_mtd,
        visaPaymentsThisMonth: metrics.visa_online_mtd,
        mcChargebacksThisMonth: metrics.mc_chargebacks_mtd,
        mcTransactionsLastMonth: metrics.mc_payments_last_month,
        daysElapsed: month.daysElapsed,
        daysInMonth: month.daysInMonth,
      },
      thresholds,
    );
    return {
      m,
      metrics,
      reserve,
      score,
      scoreHistory,
      band,
      inputs,
      exposure: computeExposure(inputs, thresholds),
      payout,
      drill: {
        ...inputs,
        avgOnlineTicket: metrics.online_count_30 > 0 ? metrics.online_sales_30 / metrics.online_count_30 : 0,
        avgDailyPayout: Math.max(0, payout.avgDailyCardSales30 - payout.avgDailyRefunds30),
      },
      winRate,
      winRateOwn,
      ratio12: metrics.online_count_12m > 0 ? metrics.disputes_12m / metrics.online_count_12m : 0,
      monitor: mon,
      fraudBps: fraudBasisPoints(metrics.fraud_value_mtd, metrics.online_sales_mtd),
      cardTesting: {
        alert: m.status === "active" && cardTestingAlert(metrics.failed_peak, metrics.failed_avg_30, thresholds),
        failed: metrics.failed_peak,
        day: metrics.failed_peak_day,
        avg: metrics.failed_avg_30,
        multiple: metrics.failed_avg_30 > 0 ? metrics.failed_peak / metrics.failed_avg_30 : 0,
      },
    };
  });
  const active = merchants.filter((v) => v.m.status === "active");
  const events = active.reduce((s, v) => s + v.monitor.visaEvents, 0);
  const payments = active.reduce((s, v) => s + v.metrics.visa_online_mtd, 0);
  const ratio = visaRatio(events, 0, payments);
  let lastLoadedAt: string | null = null;
  for (const v of active) {
    const l = v.metrics.last_loaded_at;
    if (l && (!lastLoadedAt || l > lastLoadedAt)) lastLoadedAt = l;
  }
  return {
    workspaceId: raw.workspaceId,
    today: raw.today,
    thresholds,
    settings: raw.settings,
    merchants,
    active,
    totals: portfolioTotals(active.map((v) => v.exposure)),
    winRate: winRatePortfolio,
    month,
    visa: { events, payments, ratio, level: portfolioLevel(ratio, thresholds) },
    lastLoadedAt,
  };
}
