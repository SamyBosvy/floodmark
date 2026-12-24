import { unsupportedFigures, type FigureSources } from "./figures";

/**
 * Every sentence in an AI draft must cite an evidence ID such as [EV-0142]
 * or a source field such as [field:merchants.kyc_tier].
 * A line starting with "Missing:" states a gap and needs no citation.
 */
const CITATION = /\[(EV-\d{4,}|field:[a-z_]+\.[a-z0-9_]+)\]/g;

export interface DraftSentence {
  text: string;
  evidenceIds: string[];
  fields: string[];
  isMissingNote: boolean;
  /** Cited IDs or fields that do not exist or belong to another merchant. */
  unknown: string[];
  /** Figures as written that the cited sources do not hold. Only filled in when the sources are given. */
  wrongFigures: string[];
  ok: boolean;
}

export interface DraftAnalysis {
  sentences: DraftSentence[];
  uncited: number;
  unknown: string[];
  wrongFigures: string[];
  citedEvidenceIds: string[];
  citedFields: string[];
  ok: boolean;
}

export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // A sentence ends at . ! or ? (optionally followed by a closing bracket) before a space and a capital or a bracket.
    const parts = trimmed.split(/(?<=[.!?])\s+/u);
    for (const p of parts) {
      const s = p.trim();
      if (s) out.push(s);
    }
  }
  return out;
}

export function analyseDraft(
  text: string,
  validEvidenceIds: ReadonlySet<string>,
  validFields: ReadonlySet<string>,
  figures?: FigureSources,
): DraftAnalysis {
  const sentences: DraftSentence[] = splitSentences(text).map((s) => {
    const evidenceIds: string[] = [];
    const fields: string[] = [];
    for (const m of s.matchAll(CITATION)) {
      const c = m[1];
      if (!c) continue;
      if (c.startsWith("field:")) fields.push(c.slice(6));
      else evidenceIds.push(c);
    }
    const isMissingNote = /^(Missing|Manquant)\s*:/i.test(s);
    const unknown = [
      ...evidenceIds.filter((id) => !validEvidenceIds.has(id)),
      ...fields.filter((f) => !validFields.has(f)).map((f) => `field:${f}`),
    ];
    const cited = evidenceIds.length + fields.length > 0;
    const wrongFigures = figures && cited && unknown.length === 0 ? unsupportedFigures(s, evidenceIds, fields, figures).map((x) => x.written) : [];
    return { text: s, evidenceIds, fields, isMissingNote, unknown, wrongFigures, ok: (cited || isMissingNote) && unknown.length === 0 && wrongFigures.length === 0 };
  });
  const unknown = Array.from(new Set(sentences.flatMap((s) => s.unknown)));
  const uncited = sentences.filter((s) => !s.isMissingNote && s.evidenceIds.length + s.fields.length === 0).length;
  return {
    sentences,
    uncited,
    unknown,
    wrongFigures: sentences.flatMap((s) => s.wrongFigures),
    citedFields: Array.from(new Set(sentences.flatMap((s) => s.fields))),
    citedEvidenceIds: Array.from(new Set(sentences.flatMap((s) => s.evidenceIds))),
    ok: sentences.every((s) => s.ok),
  };
}

/** Source fields a draft may cite. Kept in one place so the prompt, the check and the screens agree. */
export const SOURCE_FIELDS: readonly string[] = [
  "merchants.name",
  "merchants.legal_form",
  "merchants.sector",
  "merchants.country",
  "merchants.onboarded_on",
  "merchants.kyc_tier",
  "merchants.health_score",
  "merchants.negative_balance",
  "daily_totals.online_sales_30d",
  "daily_totals.share_delivered_later",
  "daily_totals.avg_days_to_delivery",
  "daily_totals.card_sales_90d",
  "daily_totals.sales_30d",
  "daily_totals.refunds_30d",
  "daily_totals.failed_payments",
  "daily_totals.loaded_at",
  "disputes.value_90d",
  "disputes.count_this_month",
  "disputes.win_rate",
  "disputes.reason",
  "disputes.amount",
  "disputes.opened_on",
  "disputes.reply_deadline",
  "reserves.balance",
  "score_results.band",
  "score_results.total_points",
  "score_results.points",
  "exposure.future_delivery",
  "exposure.expected_chargebacks",
  "exposure.refund",
  "exposure.total",
  "exposure.uncovered",
  "exposure.expected_loss",
  "exposure.target_reserve",
  "decisions.proposal",
  "settings.coverage",
  "settings.pd",
];
