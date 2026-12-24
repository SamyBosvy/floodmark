import type { Locale } from "@/i18n";
import { addDays } from "@/lib/format";
import {
  CLEAN_MONTHS, MEASURES, PLAN_LENGTHS, measuresFor, monthFigures, nextMonth, planProgress, planState, startRatios, type DisputeReason, type Measure, type PlanTerms, type Ratios, type Thresholds,
} from "@/lib/risk";
import type { MerchantView } from "./portfolio";
import type { AuditRow, DailyRow, DisputeRow } from "./types";

export interface PlanMeasure {
  key: Measure;
  due: string;
  done: { by: string; on: string } | null;
}
export interface RemediationPlan extends PlanTerms {
  id: string;
  merchantId: string;
  by: string;
  byId: string;
  on: string;
  causes: DisputeReason[];
  measures: PlanMeasure[];
  lang: Locale;
  /** What was agreed with the merchant. */
  note: string;
  ended: { outcome: "solved" | "failed"; by: string; on: string; reason: string } | null;
}
export interface StartPlanInput {
  merchantId: string;
  length: number;
  causes: DisputeReason[];
  measures: Array<{ key: Measure; due: string }>;
  lang: Locale;
  note: string;
}
export type PlanStepInput = { planId: string } & ({ step: "measure"; measure: Measure } | { step: "end"; outcome: "solved" | "failed"; reason: string });
export const PLAN_NOTE_MIN = 20;
/** A measure still open after this many days would not show in any month of the plan. */
export const MEASURE_LATEST_DAYS = 90;

type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => (x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {});
const text = (x: unknown): string => (typeof x === "string" ? x : "");

/** Every improvement plan on record, newest first. The months are not in the log: they are counted again from the data each time. */
export function plansOf(audit: readonly AuditRow[]): RemediationPlan[] {
  const map = new Map<string, RemediationPlan>();
  for (const r of [...audit].filter((x) => x.action.startsWith("remediation.")).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const a = fields(r.after);
    const id = text(a["plan"]);
    const plan = map.get(id);
    const mark = { by: r.actor_name, on: text(a["on"]) || r.at.slice(0, 10) };
    if (r.action === "remediation.started" && id && !plan && r.merchant_id) {
      const start = fields(a["start"]);
      if (typeof start["visa"] !== "number" || typeof start["mastercard"] !== "number" || typeof a["length"] !== "number" || !text(a["first"])) continue;
      const list = Array.isArray(a["measures"]) ? a["measures"].map(fields) : [];
      map.set(id, {
        id, merchantId: r.merchant_id, byId: r.actor_id ?? "", ...mark, first: text(a["first"]), length: a["length"], start: { visa: start["visa"], mastercard: start["mastercard"] },
        causes: Array.isArray(a["causes"]) ? (a["causes"] as DisputeReason[]) : [], measures: list.flatMap((m) => { const key = MEASURES.find((k) => k === m["key"]); return key ? [{ key, due: text(m["due"]), done: null }] : []; }),
        lang: a["lang"] === "fr" ? "fr" : "en", note: r.reason ?? "", ended: null,
      });
    } else if (!plan || plan.ended) continue;
    else if (r.action === "remediation.measure") {
      const m = plan.measures.find((x) => x.key === a["measure"]);
      if (m) m.done ??= mark;
    } else if (r.action === "remediation.ended") plan.ended = { ...mark, outcome: a["outcome"] === "solved" ? "solved" : "failed", reason: r.reason ?? "" };
  }
  return [...map.values()].sort((a, b) => b.on.localeCompare(a.on));
}

export const merchantDisputes = (disputes: readonly DisputeRow[], merchantId: string) => disputes.filter((d) => d.merchant_id === merchantId);
export const progressOf = (plan: RemediationPlan, days: readonly DailyRow[], disputes: readonly DisputeRow[], today: string, t: Thresholds) => planProgress(plan, days, merchantDisputes(disputes, plan.merchantId), plan.ended ? plan.ended.on : today, t);
/** The ratios a plan starting on this day starts from. */
export function startOf(days: readonly DailyRow[], disputes: readonly DisputeRow[], on: string): Ratios {
  const month = on.slice(0, 7);
  return startRatios(monthFigures(days, disputes, nextMonth(month, -1)), monthFigures(days, disputes, month));
}

export type PlanRefusal = "invalid" | "forbidden";
type Entry = { action: string; entity: string; entityId: string; merchantId: string; after: object; reason: string | null };
interface Who {
  id: string;
  mayWork: boolean;
  mayReview: boolean;
}

export function startPlanEntry(id: string, who: Who, v: MerchantView, running: boolean, input: StartPlanInput, start: Ratios, today: string, t: Thresholds): { refused: PlanRefusal } | Entry {
  if (!who.mayWork) return { refused: "forbidden" };
  const keys = new Set(input.measures.map((m) => m.key));
  const allowed = measuresFor(input.causes);
  const ok =
    v.m.status === "active" && !running && (start.visa >= t.nwWatch || start.mastercard >= t.nwWatch) && PLAN_LENGTHS.some((x) => x === input.length) && input.causes.length > 0 &&
    keys.size > 0 && keys.size === input.measures.length && input.measures.every((m) => allowed.includes(m.key) && m.due >= today && m.due <= addDays(today, MEASURE_LATEST_DAYS)) && input.note.trim().length >= PLAN_NOTE_MIN;
  if (!ok) return { refused: "invalid" };
  return {
    action: "remediation.started", entity: "remediation", entityId: v.m.name, merchantId: v.m.id,
    after: { plan: id, on: today, first: nextMonth(today.slice(0, 7)), length: input.length, start, causes: input.causes, measures: input.measures, lang: input.lang },
    reason: input.note.trim(),
  };
}

/** Ending a plan is a lead's call, and not the one of whoever runs it. It is only solved once the months say so. */
export function planStepEntry(who: Who, v: MerchantView, plan: RemediationPlan, input: PlanStepInput, days: readonly DailyRow[], disputes: readonly DisputeRow[], today: string, t: Thresholds): { refused: PlanRefusal } | Entry {
  const entry = (action: string, after: object, reason: string | null): Entry => ({ action: `remediation.${action}`, entity: "remediation", entityId: v.m.name, merchantId: v.m.id, after: { plan: plan.id, on: today, ...after }, reason });
  if (input.step === "measure") {
    if (!who.mayWork) return { refused: "forbidden" };
    return !plan.ended && plan.measures.some((m) => m.key === input.measure && !m.done) ? entry("measure", { measure: input.measure }, null) : { refused: "invalid" };
  }
  if (!who.mayReview || plan.byId === who.id) return { refused: "forbidden" };
  const solved = planState(progressOf(plan, days, disputes, today, t)).clean >= CLEAN_MONTHS;
  if (plan.ended || input.reason.trim().length < PLAN_NOTE_MIN || (input.outcome === "solved" && !solved)) return { refused: "invalid" };
  return entry("ended", { outcome: input.outcome }, input.reason.trim());
}

export interface ExampleCandidate {
  merchantId: string;
  on: string;
}
/** Merchants whose dispute counts look like a plan that worked (a bad month, then only quiet ones) or failed (three bad months in a row). */
export function exampleCandidates(ids: readonly string[], disputes: readonly DisputeRow[], today: string, t: Thresholds): Record<"works" | "fails", ExampleCandidate[]> {
  const now = today.slice(0, 7);
  const works: Array<ExampleCandidate & { rank: number }> = [];
  const fails: typeof works = [];
  for (const merchantId of ids) {
    const mine = merchantDisputes(disputes, merchantId);
    const events = (back: number) => {
      const m = monthFigures([], mine, nextMonth(now, -back));
      return Math.max(m.visa.events, m.mastercard.events);
    };
    const on = (back: number) => `${nextMonth(now, -back)}-26`;
    const last = [1, 2, 3, 4].map(events);
    const back = [4, 3, 2].find((b) => last[b - 1]! >= t.nwMinEvents && last.slice(0, b - 1).every((n) => n < t.nwMinEvents));
    if (back) works.push({ merchantId, on: on(back), rank: back * 100 + last[back - 1]! });
    if (last.slice(0, 3).every((n) => n >= t.nwMinEvents)) fails.push({ merchantId, on: on(3), rank: Math.min(last[0]!, last[1]!) });
  }
  const sorted = (list: typeof works) => list.sort((a, b) => b.rank - a.rank).map(({ merchantId, on: day }) => ({ merchantId, on: day }));
  return { works: sorted(works), fails: sorted(fails) };
}
