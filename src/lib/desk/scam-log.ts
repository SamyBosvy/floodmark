import {
  NEW_ONLY, SCAM_CHECKS, SCAM_KINDS, SCAM_TRIGGERS, approvalSignal, dueAt, isNewMerchant, type ApprovalSignal, type CheckAnswer, type ScamCheck, type ScamKind, type ScamTrigger,
} from "@/lib/risk";
import type { MerchantView } from "./portfolio";
import type { AuditRow, DailyRow } from "./types";

interface Mark {
  by: string;
  byId: string;
  at: string;
}
export type ScamAnswers = Partial<Record<ScamCheck, CheckAnswer>>;
export interface ScamCase {
  id: string;
  merchantId: string;
  trigger: ScamTrigger;
  metAt: string;
  due: string;
  opened: Mark;
  note: string;
  started: Mark | null;
  finding: (Mark & { result: "scam" | "legit"; kind: ScamKind | null; answers: ScamAnswers; reason: string }) | null;
  /** The last time a lead sent the finding back. */
  returned: (Mark & { reason: string }) | null;
  decided: (Mark & { reason: string }) | null;
  blocked: Mark | null;
}
export interface OpenScamInput {
  merchantId: string;
  trigger: ScamTrigger;
  /** When the alert came in. Ignored for the approval trigger, which is read from the figures. */
  metAt: string;
  note: string;
}
export type StepScamInput = { caseId: string } & (
  | { step: "start" }
  | { step: "finding"; result: "scam" | "legit"; kind: ScamKind | null; answers: ScamAnswers; reason: string }
  | { step: "confirm"; reason: string }
  | { step: "return"; reason: string }
  | { step: "blocked" }
);
export const SCAM_NOTE_MIN = 20;
/** An alert older than this is a matter for the archive, not for the queue. */
export const SCAM_OLDEST_DAYS = 30;

type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => (x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {});
const text = (x: unknown): string => (typeof x === "string" ? x : "");

/** Every scam case on record, the most urgent clock first within each day it came in. */
export function scamCasesOf(audit: readonly AuditRow[]): ScamCase[] {
  const map = new Map<string, ScamCase>();
  for (const r of [...audit].filter((x) => x.action.startsWith("scam.")).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const a = fields(r.after);
    const c = map.get(text(a["case"]));
    const mark: Mark = { by: r.actor_name, byId: r.actor_id ?? "", at: text(a["at"]) || r.at };
    const reason = r.reason ?? "";
    if (r.action === "scam.opened") {
      const trigger = SCAM_TRIGGERS.find((t) => t === a["trigger"]);
      const [id, metAt] = [text(a["case"]), text(a["met_at"])];
      if (!c && id && trigger && metAt && r.merchant_id) map.set(id, { id, merchantId: r.merchant_id, trigger, metAt, due: dueAt(metAt), opened: mark, note: reason, started: null, finding: null, returned: null, decided: null, blocked: null });
    } else if (!c) continue;
    else if (r.action === "scam.started") c.started ??= mark;
    else if (r.action === "scam.finding" && !c.finding) c.finding = { ...mark, result: a["result"] === "scam" ? "scam" : "legit", kind: SCAM_KINDS.find((k) => k === a["scam_kind"]) ?? null, answers: fields(a["answers"]) as ScamAnswers, reason };
    else if (r.action === "scam.returned" && c.finding && !c.decided) Object.assign(c, { finding: null, returned: { ...mark, reason } });
    else if (r.action === "scam.confirmed" && c.finding) c.decided ??= { ...mark, reason };
    else if (r.action === "scam.blocked" && c.decided) c.blocked ??= mark;
  }
  return [...map.values()].sort((a, b) => a.due.localeCompare(b.due));
}

export const SCAM_STAGES = ["waiting", "looking", "decision", "block", "stopped", "cleared"] as const;
export type ScamStage = (typeof SCAM_STAGES)[number];
export function scamStage(c: ScamCase): ScamStage {
  if (!c.started) return "waiting";
  if (!c.finding) return "looking";
  if (!c.decided) return "decision";
  return c.finding.result === "legit" ? "cleared" : c.blocked ? "stopped" : "block";
}
export const scamOver = (s: ScamStage): boolean => s === "stopped" || s === "cleared";
/** Started after the 72 hours, or still not started when they are up. */
export const startedLate = (c: ScamCase, now: string): boolean => (c.started?.at ?? now) > c.due;

/** Signals someone has looked at and set aside, with the reason. */
export const setAsideOf = (audit: readonly AuditRow[]): Array<{ merchantId: string; metAt: string }> =>
  audit.filter((r) => r.action === "scam.set_aside" && r.merchant_id).map((r) => ({ merchantId: r.merchant_id!, metAt: text(fields(r.after)["met_at"]) }));
/** One attack is one signal: anything on the same merchant within a week of it has been dealt with. */
export function signalOpen(merchantId: string, s: ApprovalSignal, cases: readonly ScamCase[], aside: ReturnType<typeof setAsideOf>): boolean {
  const near = (iso: string) => Math.abs(Date.parse(iso) - Date.parse(s.metAt)) <= 7 * 86_400_000;
  return !cases.some((c) => c.merchantId === merchantId && (near(c.metAt) || !scamOver(scamStage(c)))) && !aside.some((x) => x.merchantId === merchantId && near(x.metAt));
}

export type ScamRefusal = "invalid" | "forbidden";
type Entry = { action: string; entity: string; entityId: string; merchantId: string; after: object; reason: string | null };
interface Who {
  id: string;
  mayWork: boolean;
  mayReview: boolean;
}
const entryOf = (v: MerchantView, action: string, after: object, reason: string | null): Entry => ({ action: `scam.${action}`, entity: "scam", entityId: v.m.name, merchantId: v.m.id, after, reason });
const long = (s: string) => s.trim().length >= SCAM_NOTE_MIN;

export function openScamEntry(id: string, who: Who, v: MerchantView, cases: readonly ScamCase[], input: OpenScamInput, days: readonly DailyRow[], today: string, now: string): { refused: ScamRefusal } | Entry {
  if (!who.mayWork) return { refused: "forbidden" };
  const metAt = input.trigger === "approval" ? approvalSignal(days, today)?.metAt : input.metAt;
  const at = metAt ? Date.parse(metAt) : NaN;
  const ok =
    v.m.status === "active" && !cases.some((c) => c.merchantId === v.m.id && !scamOver(scamStage(c))) && Number.isFinite(at) && at <= Date.parse(now) && at >= Date.parse(now) - SCAM_OLDEST_DAYS * 86_400_000 &&
    (!NEW_ONLY.includes(input.trigger) || isNewMerchant(v.m.onboarded_on, metAt!)) && long(input.note);
  if (!ok) return { refused: "invalid" };
  const met = new Date(at).toISOString();
  return entryOf(v, "opened", { case: id, at: now, trigger: input.trigger, met_at: met, due: dueAt(met) }, input.note.trim());
}

/** Not a case: Mastercard leaves out attacks that guess card numbers, and faults on the acquirer's side. */
export function setAsideEntry(who: Who, v: MerchantView, reason: string, days: readonly DailyRow[], today: string): { refused: ScamRefusal } | Entry {
  if (!who.mayWork) return { refused: "forbidden" };
  const s = approvalSignal(days, today);
  return s && long(reason) ? entryOf(v, "set_aside", { trigger: "approval", met_at: s.metAt }, reason.trim()) : { refused: "invalid" };
}

/** The finding is one person's, the decision another's. A block follows only a confirmed scam. */
export function scamStepEntry(who: Who, v: MerchantView, c: ScamCase, input: StepScamInput, now: string): { refused: ScamRefusal } | Entry {
  const stage = scamStage(c);
  const make = (action: string, after: object = {}, reason: string | null = null) => entryOf(v, action, { case: c.id, at: now, ...after }, reason);
  if (input.step === "confirm" || input.step === "return") {
    if (!who.mayReview || c.finding?.byId === who.id) return { refused: "forbidden" };
    if (stage !== "decision" || !long(input.reason)) return { refused: "invalid" };
    return make(input.step === "confirm" ? "confirmed" : "returned", { result: c.finding!.result }, input.reason.trim());
  }
  if (!who.mayWork) return { refused: "forbidden" };
  if (input.step === "start") return stage === "waiting" ? make("started", { late: startedLate(c, now) }) : { refused: "invalid" };
  if (input.step === "blocked") return stage === "block" ? make("blocked") : { refused: "invalid" };
  const all = SCAM_CHECKS.every((k) => input.answers[k] === "ok" || input.answers[k] === "concern");
  const scam = input.result === "scam";
  const fits = scam ? input.kind !== null && SCAM_CHECKS.some((k) => input.answers[k] === "concern") : input.kind === null;
  if (stage !== "looking" || !all || !fits || !long(input.reason)) return { refused: "invalid" };
  return make("finding", { result: input.result, answers: input.answers, ...(scam ? { scam_kind: input.kind } : {}) }, input.reason.trim());
}
