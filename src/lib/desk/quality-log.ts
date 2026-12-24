import { agreement, CRITERIA, MARKS, needsNote, scoreOf, type Criterion, type Mark, type Marks } from "@/lib/risk";
import type { AuditRow, DecisionRow, DisputeRow } from "./types";

/**
 * Quality checks have no table: a reviewer's marks and the agreed marks are entries in the append-only log, so a score
 * cannot be quietly changed. A case takes two reviewers at most, then a lead records what they agreed.
 */
export interface QualityScore {
  byId: string;
  by: string;
  at: string;
  marks: Marks;
  note: string;
}
export interface QualityRecord {
  scores: QualityScore[];
  agreed: QualityScore | null;
}
export interface QualityInput {
  disputeId: string;
  marks: Marks;
  note: string;
}
export const NOTE_MIN = 10;

const text = (x: unknown): string => (typeof x === "string" ? x : "");
const isMark = (x: unknown): x is Mark => MARKS.some((m) => m === x);
function marksOf(after: unknown): Marks | null {
  const m = (after as { marks?: Record<string, unknown> } | null)?.marks;
  if (!m || !CRITERIA.every((c) => isMark(m[c]))) return null;
  return Object.fromEntries(CRITERIA.map((c) => [c, m[c]])) as Record<Criterion, Mark>;
}

export function qualityOf(audit: readonly AuditRow[]): Map<string, QualityRecord> {
  const out = new Map<string, QualityRecord>();
  for (const r of [...audit].filter((x) => x.action.startsWith("quality.")).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const marks = marksOf(r.after);
    if (!marks || !r.entity_id) continue;
    const rec = out.get(r.entity_id) ?? { scores: [], agreed: null };
    const entry: QualityScore = { byId: r.actor_id ?? "", by: r.actor_name, at: r.at, marks, note: text((r.after as { note?: unknown } | null)?.note) || (r.reason ?? "") };
    if (r.action === "quality.scored" && rec.scores.length < 2 && !rec.scores.some((s) => s.byId === entry.byId)) rec.scores.push(entry);
    else if (r.action === "quality.agreed" && rec.scores.length === 2 && !rec.agreed) rec.agreed = entry;
    out.set(r.entity_id, rec);
  }
  return out;
}

/**
 * What counts for the results. One reviewer is enough for most cases. A calibration case counts once both reviewers gave
 * the same marks or a lead has settled the difference; until then its marks stay hidden from everyone but their author.
 */
export function settledMarks(rec: QualityRecord | undefined, calibrate: boolean): Marks | null {
  const [a, b] = rec?.scores ?? [];
  if (!a) return null;
  if (!calibrate && !b) return a.marks;
  return rec?.agreed?.marks ?? (b && agreement(a.marks, b.marks) === 1 ? a.marks : null);
}
export type CaseStatus = "todo" | "second" | "settle" | "done";
export function caseStatus(rec: QualityRecord | undefined, calibrate: boolean): CaseStatus {
  if (!rec?.scores.length) return "todo";
  if (settledMarks(rec, calibrate)) return "done";
  return rec.scores.length < 2 ? "second" : "settle";
}

/** The month a case belongs to: when the reply left, or else the last day it could have. */
export const monthOf = (d: Pick<DisputeRow, "sent_at" | "reply_deadline">): string => (d.sent_at ?? d.reply_deadline).slice(0, 7);

/** A dispute is checked once the desk has made its decision on it. */
export const isFinished = (d: Pick<DisputeRow, "type" | "status">): boolean => d.type === "dispute" && (d.status === "accepted" || d.status === "closed" || d.status === "sent");

/** Everyone who worked on the case, by id and by name: the demo's past work carries names only. */
export function handlersOf(d: DisputeRow, decisions: readonly DecisionRow[], audit: readonly AuditRow[]): { ids: Set<string>; names: Set<string> } {
  const ids = new Set<string>();
  const names = new Set<string>();
  const add = (id: string | null, name: string | null) => {
    if (id) ids.add(id);
    if (name) names.add(name);
  };
  for (const x of decisions) {
    if (x.dispute_id !== d.id) continue;
    add(x.maker_id, x.maker_name);
    add(x.checker_id, x.checker_name);
  }
  for (const a of audit) if (a.entity === "dispute" && a.entity_id === d.ref && a.action.startsWith("dispute.")) add(a.actor_id, a.actor_name);
  add(null, d.sent_by_name);
  return { ids, names };
}

export type QualityRefusal = "invalid" | "forbidden";
interface Reviewer {
  id: string;
  name: string;
  mayScore: boolean;
  mayAgree: boolean;
}
type Entry = { action: string; entity: string; entityId: string; merchantId: string; after: { marks: Marks; score?: number | null; note?: string }; reason: string | null };

/** Whether this person may still score the case. */
export function mayScore(who: Reviewer, d: DisputeRow, rec: QualityRecord | undefined, handlers: ReturnType<typeof handlersOf>): "yes" | "role" | "own" | "done" | "full" | "open" {
  if (!who.mayScore) return "role";
  if (!isFinished(d)) return "open";
  if (handlers.ids.has(who.id) || handlers.names.has(who.name)) return "own";
  if (rec?.scores.some((s) => s.byId === who.id)) return "done";
  return (rec?.scores.length ?? 0) >= 2 ? "full" : "yes";
}

const noteOk = (marks: Marks, note: string) => !needsNote(marks) || note.trim().length >= NOTE_MIN;
/** The note travels with the marks, which the log screen never prints: a second reviewer must not read the first one's view. */
export function scoreEntry(who: Reviewer, d: DisputeRow, rec: QualityRecord | undefined, handlers: ReturnType<typeof handlersOf>, marks: Marks, note: string): { refused: QualityRefusal } | Entry {
  const may = mayScore(who, d, rec, handlers);
  if (may === "role" || may === "own") return { refused: "forbidden" };
  if (may !== "yes" || !noteOk(marks, note) || scoreOf(marks).total === null) return { refused: "invalid" };
  return { action: "quality.scored", entity: "dispute", entityId: d.ref, merchantId: d.merchant_id, after: { marks, note: note.trim() }, reason: null };
}
export function agreeEntry(who: Reviewer, d: DisputeRow, rec: QualityRecord | undefined, marks: Marks, note: string): { refused: QualityRefusal } | Entry {
  if (!who.mayAgree) return { refused: "forbidden" };
  if (rec?.scores.length !== 2 || rec.agreed || note.trim().length < NOTE_MIN || scoreOf(marks).total === null) return { refused: "invalid" };
  return { action: "quality.agreed", entity: "dispute", entityId: d.ref, merchantId: d.merchant_id, after: { marks, score: scoreOf(marks).total }, reason: note.trim() };
}
