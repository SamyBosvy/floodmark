import { DEFAULT_THRESHOLDS } from "./thresholds";
import { BANDS, type Band, type Thresholds } from "./types";

/**
 * Checks the figures in an AI draft against the sources it cites. A citation proves that a source exists;
 * this proves that the amount, percentage or number of days written next to it is the one the source holds.
 */
export type FigureKind = "eur" | "pct" | "days";
export interface Figure {
  kind: FigureKind;
  value: number;
  /** Half of the last written digit, so "86.4k" and "60%" may be rounded. */
  tolerance: number;
  written: string;
}
type Fact = { kind: FigureKind; value: number };
/** Source field to the figures it holds. A field that is absent was not recorded, so nothing can be said about it. */
export type Facts = ReadonlyMap<string, ReadonlyArray<Fact>>;
export interface FigureSources {
  facts: Facts;
  /** Evidence ID to its text. */
  evidence: ReadonlyMap<string, string>;
}

/** Periods every report uses ("last 30 days"). They describe the measure, not the merchant. */
const PERIODS = new Set([7, 14, 30, 60, 90, 365]);
/** These fields hold no amount, percentage or number of days, so they cannot support one. */
const WORDS_ONLY = ["merchants.name", "merchants.legal_form", "merchants.sector", "merchants.country", "merchants.onboarded_on", "merchants.kyc_tier", "merchants.health_score", "score_results.total_points", "score_results.points", "disputes.count_this_month", "disputes.reason", "disputes.opened_on", "disputes.reply_deadline", "daily_totals.failed_payments", "daily_totals.loaded_at"];

/** Grouped thousands (86,400 or 86 400) or a plain number, with up to two decimals. */
const NUMBER = String.raw`\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+(?!\d)(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const FIGURE = new RegExp(
  String.raw`(?:€|EUR)[\s\u00a0\u202f]?(${NUMBER})([\s\u00a0\u202f]?(?:k|m|million)\b)?|(${NUMBER})([\s\u00a0\u202f]?(?:k|m|million))?[\s\u00a0\u202f]?(?:€|EUR\b|euros?\b)|(\d+(?:[.,]\d+)?)[\s\u00a0\u202f]?%|(\d+(?:[.,]\d+)?)[\s\u00a0\u202f](?:days?|jours?)\b`,
  "giu",
);

function parse(raw: string): { value: number; step: number } {
  const s = raw.replace(/[\s\u00a0\u202f]/g, "");
  const decimals = /[.,](\d{1,2})$/.exec(s)?.[1] ?? "";
  const whole = (decimals ? s.slice(0, -decimals.length - 1) : s).replace(/[.,]/g, "");
  return { value: Number(decimals ? `${whole}.${decimals}` : whole), step: 10 ** -decimals.length };
}

export function figuresIn(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of text.replace(/\[[^\]]*\]/g, " ").matchAll(FIGURE)) {
    const money = m[1] ?? m[3];
    const raw = money ?? m[5] ?? m[6];
    if (!raw) continue;
    const unit = (m[2] ?? m[4] ?? "").trim().toLowerCase();
    const scale = unit === "k" ? 1000 : unit ? 1_000_000 : 1;
    const { value, step } = parse(raw);
    const kind: FigureKind = money ? "eur" : m[5] ? "pct" : "days";
    if (kind === "days" && PERIODS.has(value)) continue;
    out.push({ kind, value: value * scale, tolerance: (step * scale) / 2 + 1e-6, written: m[0].trim() });
  }
  return out;
}

const matches = (f: Figure, fact: Fact) => f.kind === fact.kind && Math.abs(f.value - fact.value) <= f.tolerance;

/** The figures each source field held when a snapshot was taken. */
export function factsFromSnapshot(s: Record<string, unknown> | null | undefined, t: Thresholds = DEFAULT_THRESHOLDS): Map<string, Fact[]> {
  const facts = new Map<string, Fact[]>(WORDS_ONLY.map((f) => [f, []]));
  const n = (key: string) => (typeof s?.[key] === "number" ? (s[key] as number) : null);
  const put = (field: string, kind: FigureKind, ...values: Array<number | null>) => {
    const known = values.filter((v): v is number => v !== null);
    if (known.length > 0) facts.set(field, known.map((value) => ({ kind, value })));
  };
  const daily = n("avgDailyOnlineSales30");
  const share = n("shareDeliveredLater");
  const days = n("avgDaysToDelivery");
  const reserve = n("reserveHeld");
  const ead = n("ead");
  const disputeValue = n("disputeValue90");
  const winRate = n("winRate");
  put("daily_totals.online_sales_30d", "eur", daily, daily === null ? null : daily * 30);
  put("daily_totals.share_delivered_later", "pct", share === null ? null : share * 100);
  put("daily_totals.avg_days_to_delivery", "days", days);
  put("daily_totals.card_sales_90d", "eur", n("cardSales90"));
  put("daily_totals.sales_30d", "eur", n("sales30"));
  put("daily_totals.refunds_30d", "eur", n("refunds30"));
  put("disputes.value_90d", "eur", disputeValue);
  put("disputes.win_rate", "pct", winRate === null ? null : winRate * 100);
  put("merchants.negative_balance", "eur", n("negativeBalance"));
  put("reserves.balance", "eur", reserve);
  put("exposure.future_delivery", "eur", daily === null || share === null || days === null ? null : daily * share * days);
  put("exposure.expected_chargebacks", "eur", disputeValue === null || winRate === null ? null : disputeValue * (1 - winRate));
  put("exposure.refund", "eur", n("refunds30"));
  put("exposure.total", "eur", ead);
  put("exposure.uncovered", "eur", n("uncovered") ?? (ead === null || reserve === null ? null : Math.max(0, ead - reserve)));
  put("exposure.expected_loss", "eur", n("expectedLoss"));
  put("exposure.target_reserve", "eur", n("targetReserve"));
  const band = s?.["band"] as Band;
  if (BANDS.includes(band)) {
    put("settings.coverage", "pct", t.coverage[band] * 100);
    put("settings.pd", "pct", t.pd[band] * 100);
    put("score_results.band", "pct", t.coverage[band] * 100, t.pd[band] * 100);
  }
  return facts;
}

/** Figures in one sentence that none of its cited sources holds. Empty when a cited source was not recorded. */
export function unsupportedFigures(sentence: string, evidenceIds: readonly string[], fields: readonly string[], src: FigureSources): Figure[] {
  const allowed: Fact[] = [];
  for (const id of evidenceIds) {
    const text = src.evidence.get(id);
    if (text === undefined) return [];
    allowed.push(...figuresIn(text));
  }
  for (const f of fields) {
    const known = src.facts.get(f);
    if (!known) return [];
    allowed.push(...known);
  }
  return figuresIn(sentence).filter((x) => !allowed.some((a) => matches(x, a)));
}

export interface FigureChange {
  field: string;
  kind: FigureKind;
  then: number;
  now: number;
}

/** Cited fields whose figure has moved since the draft was written. Nothing is wrong with the draft: the data changed. */
export function figuresChanged(fields: readonly string[], then: Facts, now: Facts): FigureChange[] {
  const out: FigureChange[] = [];
  for (const field of new Set(fields)) {
    const a = then.get(field)?.[0];
    const b = now.get(field)?.[0];
    if (a && b && Math.abs(a.value - b.value) >= (a.kind === "eur" ? 1 : 0.5)) out.push({ field, kind: a.kind, then: a.value, now: b.value });
  }
  return out;
}
