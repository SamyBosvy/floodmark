import { REPLY_COST_EUR, checkEvidence, type ChecklistResult } from "./disputes";
import type { DisputeReason } from "./types";

/**
 * Quality checks on finished disputes: which cases are checked, how they are scored, and how far two reviewers agree.
 * Weights, pass mark and sample size are Northwind assumptions.
 */
export const CRITERIA = ["decision", "evidence", "time", "record", "privacy"] as const;
export type Criterion = (typeof CRITERIA)[number];
export const MARKS = ["met", "partly", "missed", "na"] as const;
export type Mark = (typeof MARKS)[number];
export type Marks = Record<Criterion, Mark>;

/** The decision itself weighs most: a tidy file cannot make up for the wrong call. */
export const WEIGHTS: Record<Criterion, number> = { decision: 35, evidence: 25, time: 15, record: 15, privacy: 10 };
/** Missing one of these fails the case, whatever the rest scores. */
export const CRITICAL: readonly Criterion[] = ["time", "privacy"];
export const PASS_MARK = 85;
export const SAMPLE_SIZE = 20;
/** How many cases of the sample two reviewers mark without seeing each other. */
export const CALIBRATION_SIZE = 5;
export const LARGE_AMOUNT = 500;

const POINTS: Record<Exclude<Mark, "na">, number> = { met: 1, partly: 0.5, missed: 0 };

export interface Score {
  /** 0 to 100. Null when nothing could be judged. */
  total: number | null;
  critical: Criterion[];
  passed: boolean;
}
/** Criteria that do not apply are left out, and the others share their weight. */
export function scoreOf(marks: Marks): Score {
  let got = 0;
  let of = 0;
  for (const c of CRITERIA) {
    const m = marks[c];
    if (m === "na") continue;
    of += WEIGHTS[c];
    got += WEIGHTS[c] * POINTS[m];
  }
  const critical = CRITICAL.filter((c) => marks[c] === "missed");
  const total = of === 0 ? null : critical.length > 0 ? 0 : Math.round((got / of) * 100);
  return { total, critical, passed: total !== null && total >= PASS_MARK };
}
/** Anything below "met" has to be explained: a mark without a reason teaches nobody. */
export const needsNote = (marks: Marks): boolean => CRITERIA.some((c) => marks[c] === "partly" || marks[c] === "missed");

/** The share of criteria on which two reviewers gave the same mark. */
export const agreement = (a: Marks, b: Marks): number => CRITERIA.filter((c) => a[c] === b[c]).length / CRITERIA.length;

export type Flag = "gave_up_with_evidence" | "replied_without_evidence" | "large";
export interface QualityCase {
  ref: string;
  reason: DisputeReason;
  amount: number;
  payment_date: string;
  /** Whether the desk gave up or replied. */
  accepted: boolean;
  evidence: ReadonlyArray<{ type: string; date: string }>;
  /** The desk's usual win rate for this reason. */
  winRate: number | null;
}
export function flagsOf(c: QualityCase, check: ChecklistResult = checkEvidence(c.reason, c.evidence, c.payment_date)): Flag[] {
  const out: Flag[] = [];
  if (c.accepted && check.canReply && c.amount * (c.winRate ?? 0) > REPLY_COST_EUR) out.push("gave_up_with_evidence");
  if (!c.accepted && !check.canReply) out.push("replied_without_evidence");
  if (c.amount >= LARGE_AMOUNT) out.push("large");
  return out;
}

/** The same text always gives the same number, so a month's draw can be repeated and nobody picks their own cases. */
export function drawNumber(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Half the sample is drawn from the flagged cases, one kind after the other; the rest from everything else at random.
 * Cases already checked always stay in. A few, drawn apart, are marked by two reviewers.
 */
type Drawn = { random: boolean; calibrate: boolean };
export function drawSample<T extends { ref: string; flags: readonly Flag[] }>(cases: readonly T[], month: string, checked: ReadonlySet<string> = new Set(), size: number = SAMPLE_SIZE): Array<T & Drawn> {
  const order = [...cases].sort((a, b) => drawNumber(`${month}:${a.ref}`) - drawNumber(`${month}:${b.ref}`));
  const taken = new Map<string, T & Drawn>();
  const kinds: Flag[] = ["gave_up_with_evidence", "replied_without_evidence", "large"];
  const half = Math.ceil(Math.min(size, order.length) / 2);
  for (let found = true; found && taken.size < half; ) {
    found = false;
    for (const k of kinds) {
      const next = taken.size < half ? order.find((c) => c.flags.includes(k) && !taken.has(c.ref)) : undefined;
      if (!next) continue;
      taken.set(next.ref, { ...next, random: false, calibrate: false });
      found = true;
    }
  }
  for (const c of order) if (taken.size < size && !taken.has(c.ref)) taken.set(c.ref, { ...c, random: true, calibrate: false });
  const lot = (c: { ref: string }) => drawNumber(`${month}:calibration:${c.ref}`);
  for (const c of [...taken.values()].sort((a, b) => lot(a) - lot(b)).slice(0, CALIBRATION_SIZE)) c.calibrate = true;
  for (const c of order) if (checked.has(c.ref) && !taken.has(c.ref)) taken.set(c.ref, { ...c, random: true, calibrate: false });
  return [...taken.values()];
}

export interface QualitySummary {
  checked: number;
  passed: number;
  average: number | null;
  critical: number;
  /** Per criterion: how many cases it applied to, and the share of its points that was lost. */
  lost: Array<{ criterion: Criterion; judged: number; share: number }>;
}
export function summarise(all: readonly Marks[]): QualitySummary {
  const scores = all.map(scoreOf);
  const totals = scores.map((s) => s.total).filter((x): x is number => x !== null);
  return {
    checked: all.length,
    passed: scores.filter((s) => s.passed).length,
    average: totals.length ? totals.reduce((s, x) => s + x, 0) / totals.length : null,
    critical: scores.filter((s) => s.critical.length > 0).length,
    lost: CRITERIA.map((criterion) => {
      const marks = all.map((m) => m[criterion]).filter((m): m is Exclude<Mark, "na"> => m !== "na");
      return { criterion, judged: marks.length, share: marks.length ? marks.reduce((s, m) => s + 1 - POINTS[m], 0) / marks.length : 0 };
    }).sort((a, b) => b.share - a.share),
  };
}
