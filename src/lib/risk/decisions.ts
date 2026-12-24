import { analyseDraft } from "./citations";
import { daysUntil } from "./disputes";
import type { FigureSources } from "./figures";
import { DEFAULT_THRESHOLDS } from "./thresholds";
import type { Thresholds } from "./types";

export type BlockCode =
  | "stale_snapshot"
  | "same_person"
  | "sole_trader_no_reason"
  | "uncited_sentence"
  | "unknown_evidence"
  | "wrong_figure"
  | "review_reason_missing";

export interface DecisionCheckInput {
  phase: "submit" | "approve";
  /** ISO date of the data the proposal was built on. */
  snapshotDate: string;
  /** ISO date of today. */
  today: string;
  makerId: string;
  /** The person approving; ignored on submit. */
  checkerId?: string | null;
  isSoleTrader: boolean;
  /** The reason a human wrote. AI text does not count. */
  humanReason: string | null;
  /** Reason the checker wrote, on approve. */
  reviewReason?: string | null;
  /** Text of the attached AI draft, if any. */
  draftText?: string | null;
  draftSnapshotDate?: string | null;
  /** What the cited sources held when the draft was written, to check its figures. */
  draftFigures?: FigureSources | undefined;
  validEvidenceIds?: ReadonlySet<string>;
  validFields?: ReadonlySet<string>;
  /** Evidence IDs listed on the proposal itself. */
  citedEvidenceIds?: ReadonlyArray<string>;
}

export interface Block {
  code: BlockCode;
  /** Numbers for the plain explanation, e.g. the snapshot age. */
  detail: Record<string, string | number>;
}

export function snapshotAgeDays(snapshotDate: string, today: string): number {
  return daysUntil(today, snapshotDate);
}

/**
 * The rules that block a proposal. The same function runs on submit and on approval,
 * on the screen (to explain) and on the server (to refuse).
 */
export function checkDecision(i: DecisionCheckInput, t: Thresholds = DEFAULT_THRESHOLDS): Block[] {
  const blocks: Block[] = [];
  const age = Math.max(snapshotAgeDays(i.snapshotDate, i.today), i.draftText && i.draftSnapshotDate ? snapshotAgeDays(i.draftSnapshotDate, i.today) : 0);
  if (age > t.snapshotMaxAgeDays) {
    blocks.push({ code: "stale_snapshot", detail: { age, max: t.snapshotMaxAgeDays } });
  }
  if (i.phase === "approve") {
    if (!i.checkerId || i.checkerId === i.makerId) blocks.push({ code: "same_person", detail: {} });
    if (!i.reviewReason || i.reviewReason.trim().length < 3) {
      blocks.push({ code: "review_reason_missing", detail: {} });
    }
  }
  if (i.isSoleTrader && (!i.humanReason || i.humanReason.trim().length < 10)) {
    blocks.push({ code: "sole_trader_no_reason", detail: {} });
  }
  const validIds = i.validEvidenceIds ?? new Set<string>();
  if (i.draftText && i.draftText.trim()) {
    const a = analyseDraft(i.draftText, validIds, i.validFields ?? new Set<string>(), i.draftFigures);
    if (a.uncited > 0) blocks.push({ code: "uncited_sentence", detail: { count: a.uncited } });
    if (a.unknown.length > 0) blocks.push({ code: "unknown_evidence", detail: { ids: a.unknown.join(", ") } });
    if (a.wrongFigures.length > 0) blocks.push({ code: "wrong_figure", detail: { figures: a.wrongFigures.join(", ") } });
  }
  const unknownListed = (i.citedEvidenceIds ?? []).filter((id) => !validIds.has(id));
  if (unknownListed.length > 0 && !blocks.some((b) => b.code === "unknown_evidence")) {
    blocks.push({ code: "unknown_evidence", detail: { ids: unknownListed.join(", ") } });
  }
  return blocks;
}
