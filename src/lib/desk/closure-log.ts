import type { Locale } from "@/i18n";
import { addDays } from "@/lib/format";
import {
  CLOSURE_RULES, GROUNDS, MATCH_CODES, closingSchedule, earliestLastDay, isImmediate, lastDispute, releasable, stillClaimable,
  type ClosingDates, type ClosingFigures, type Ground,
} from "@/lib/risk";
import type { MerchantView, Portfolio } from "./portfolio";
import type { AuditRow, DisputeRow } from "./types";

export const LETTERS = ["notice", "release", "final"] as const;
export type Letter = (typeof LETTERS)[number];
interface Mark {
  by: string;
  on: string;
}
export interface Closure extends ClosingDates {
  id: string;
  merchantId: string;
  by: string;
  byId: string;
  /** The day it was planned. */
  on: string;
  ground: Ground;
  match: number | null;
  lang: Locale;
  figures: ClosingFigures;
  reason: string;
  decision: (Mark & { approved: boolean; reason: string }) | null;
  cancelled: (Mark & { reason: string }) | null;
  /** The reserve is the one the letter named, whatever is held later. */
  sent: Partial<Record<"notice" | "final", Mark & { reserve: number }>>;
  matched: Mark | null;
  releases: Array<Mark & { amount: number; left: number }>;
}
export interface PlanClosureInput extends ClosingDates {
  merchantId: string;
  ground: Ground;
  match: number | null;
  lang: Locale;
  reason: string;
  /** Compliance has seen the letter. Asked for when fraud is suspected, where the wrong word can break the law. */
  compliance: boolean;
}
export const CLOSURE_STEPS = ["approve", "return", "cancel", "notice", "match", "release", "final"] as const;
export type ClosureStep = (typeof CLOSURE_STEPS)[number];
export interface StepClosureInput {
  closureId: string;
  step: ClosureStep;
  reason: string;
}
export const CLOSURE_REASON_MIN = 20;

export const closingFigures = (v: MerchantView): ClosingFigures => ({
  futureDelivery: Math.round(v.exposure.futureDelivery),
  claims: Math.round(v.exposure.expectedChargebacks + v.exposure.refund),
  negativeBalance: Math.round(v.exposure.negativeBalance),
  reserve: Math.round(v.exposure.reserveHeld),
});

type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => (x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {});
const text = (x: unknown): string => (typeof x === "string" ? x : "");

/** Every closure on record, newest first, as the log tells it. */
export function closuresOf(audit: readonly AuditRow[]): Closure[] {
  const map = new Map<string, Closure>();
  for (const r of [...audit].filter((x) => x.action.startsWith("closure.")).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const a = fields(r.after);
    const id = text(a["closure"]);
    const mark = { by: r.actor_name, on: text(a["on"]) || r.at.slice(0, 10) };
    const c = map.get(id);
    if (r.action === "closure.planned" && id && !c && r.merchant_id) {
      const ground = GROUNDS.find((g) => g === a["ground"]);
      const g = fields(a["figures"]);
      if (!ground || !text(a["last_day"]) || !text(a["last_delivery"]) || typeof g["reserve"] !== "number") continue;
      map.set(id, {
        id, merchantId: r.merchant_id, byId: r.actor_id ?? "", ...mark, ground, lastDay: text(a["last_day"]), lastDelivery: text(a["last_delivery"]), match: typeof a["match"] === "number" ? a["match"] : null,
        lang: a["lang"] === "fr" ? "fr" : "en", figures: g as unknown as ClosingFigures, reason: r.reason ?? "", decision: null, cancelled: null, sent: {}, matched: null, releases: [],
      });
    } else if (!c) continue;
    else if ((r.action === "closure.approved" || r.action === "closure.returned") && !c.decision) c.decision = { ...mark, approved: r.action === "closure.approved", reason: r.reason ?? "" };
    else if (r.action === "closure.cancelled" && !c.cancelled) c.cancelled = { ...mark, reason: r.reason ?? "" };
    else if (r.action === "closure.sent" && (a["letter"] === "notice" || a["letter"] === "final")) c.sent[a["letter"]] ??= { ...mark, reserve: typeof a["reserve"] === "number" ? a["reserve"] : c.figures.reserve };
    else if (r.action === "closure.match") c.matched ??= mark;
    else if (r.action === "closure.released" && typeof a["amount"] === "number") c.releases.push({ ...mark, amount: a["amount"], left: typeof a["left"] === "number" ? a["left"] : 0 });
  }
  return [...map.values()].sort((a, b) => b.on.localeCompare(a.on));
}

/**
 * The closure with the reserve held now. The plan asks for a higher reserve during the notice period, so the amount on
 * the day it was written is not the one that goes back. Releases are recorded here and never lower the stored balance.
 */
export function withReserveOf(c: Closure, v: Pick<MerchantView, "exposure" | "reserve">, today: string): Closure {
  const r = v.reserve;
  const full = r?.full_on && r.target_balance && today >= r.full_on ? r.target_balance : 0;
  return { ...c, figures: { ...c.figures, reserve: Math.round(Math.max(full, v.exposure.reserveHeld)) } };
}

export const releasedSoFar = (c: Closure): number => c.releases.reduce((s, r) => s + r.amount, 0);
export const openDisputeValue = (disputes: readonly DisputeRow[], merchantId: string): number =>
  disputes.filter((d) => d.merchant_id === merchantId && d.type === "dispute" && (d.status === "open" || d.status === "ready_to_send" || d.status === "sent")).reduce((s, d) => s + d.amount, 0);

export const STAGES = ["approval", "letter", "notice", "close", "release", "final", "finished", "stopped"] as const;
export type Stage = (typeof STAGES)[number];
/** Where a closure stands. An account that ends at once is closed before the letter goes out, never after. */
export function stageOf(c: Closure, v: Pick<MerchantView, "m">, today: string, openDisputes: number): Stage {
  if (c.cancelled || c.decision?.approved === false) return "stopped";
  if (!c.decision) return "approval";
  const open = v.m.status === "active";
  if (isImmediate(c.ground) && open) return "close";
  if (!c.sent.notice) return "letter";
  if (open) return today < c.lastDay ? "notice" : "close";
  if (today < lastDispute(c) || openDisputes > 0 || releasable(c.figures, c, today, releasedSoFar(c), openDisputes) > 0) return "release";
  return c.sent.final ? "finished" : "final";
}
export const isOver = (s: Stage): boolean => s === "finished" || s === "stopped";
export const matchDue = (c: Closure): string | null => (c.match && c.decision?.approved && !c.cancelled ? addDays(c.decision.on, CLOSURE_RULES.matchDays) : null);

/** Money still at risk with merchants that no longer sell. They are not in the portfolio's totals, so it is said separately. */
export function closingRisk(p: Portfolio, audit: readonly AuditRow[]): { count: number; uncovered: number } {
  const views = new Map(p.merchants.map((v) => [v.m.id, v]));
  const running = closuresOf(audit).flatMap((c) => {
    const v = views.get(c.merchantId);
    return v && c.decision?.approved && !c.cancelled && v.m.status === "closed" && p.today < lastDispute(c) ? [withReserveOf(c, v, p.today)] : [];
  });
  return { count: running.length, uncovered: running.reduce((s, c) => s + Math.max(0, stillClaimable(c.figures, c, p.today) - (c.figures.reserve - releasedSoFar(c))), 0) };
}

export type ClosureRefusal = "invalid" | "forbidden";
type Entry = { action: string; entity: string; entityId: string; merchantId: string; after: object; reason: string | null };
interface Who {
  id: string;
  mayPropose: boolean;
  mayReview: boolean;
}

export function planClosureEntry(id: string, who: Who, v: MerchantView, running: Closure | undefined, input: PlanClosureInput, today: string): { refused: ClosureRefusal } | Entry {
  if (!who.mayPropose) return { refused: "forbidden" };
  const last = earliestLastDay(input.ground, today);
  const datesOk = isImmediate(input.ground) ? input.lastDay === today : input.lastDay >= last && input.lastDay <= addDays(today, 365);
  const ok =
    v.m.status === "active" && !running && datesOk && input.lastDelivery >= input.lastDay && input.lastDelivery <= addDays(input.lastDay, CLOSURE_RULES.latestDeliveryDays) &&
    (input.match === null || MATCH_CODES[input.ground].includes(input.match)) && (input.ground !== "fraud" || input.compliance) && input.reason.trim().length >= CLOSURE_REASON_MIN;
  if (!ok) return { refused: "invalid" };
  return {
    action: "closure.planned", entity: "closure", entityId: v.m.name, merchantId: v.m.id,
    after: { closure: id, on: today, ground: input.ground, last_day: input.lastDay, last_delivery: input.lastDelivery, match: input.match, lang: input.lang, figures: closingFigures(v) },
    reason: input.reason.trim(),
  };
}

/** One step of a running closure. Money and decisions need a lead who did not plan it; letters can go out with an analyst. */
export function closureStepEntry(who: Who, v: MerchantView, planned: Closure, input: StepClosureInput, today: string, openDisputes: number): { refused: ClosureRefusal } | Entry {
  const c = withReserveOf(planned, v, today);
  const stage = stageOf(c, v, today, openDisputes);
  const reason = input.reason.trim();
  const entry = (action: string, after: object = {}, why: string | null = null): Entry => ({ action: `closure.${action}`, entity: "closure", entityId: v.m.name, merchantId: v.m.id, after: { closure: c.id, on: today, ...after }, reason: why });
  const { step } = input;
  if (step === "approve" || step === "return") {
    if (!who.mayReview || c.byId === who.id) return { refused: "forbidden" };
    return stage === "approval" && reason.length >= CLOSURE_REASON_MIN ? entry(step === "approve" ? "approved" : "returned", {}, reason) : { refused: "invalid" };
  }
  if (step === "cancel") {
    if (!who.mayReview) return { refused: "forbidden" };
    return v.m.status === "active" && c.decision?.approved && !c.cancelled && reason.length >= CLOSURE_REASON_MIN ? entry("cancelled", {}, reason) : { refused: "invalid" };
  }
  if (step === "release") {
    if (!who.mayReview) return { refused: "forbidden" };
    const amount = stage === "release" ? releasable(c.figures, c, today, releasedSoFar(c), openDisputes) : 0;
    return amount > 0 ? entry("released", { amount, left: c.figures.reserve - releasedSoFar(c) - amount }) : { refused: "invalid" };
  }
  if (!who.mayPropose) return { refused: "forbidden" };
  if (step === "match") return matchDue(c) && !c.matched ? entry("match", { match: c.match }) : { refused: "invalid" };
  return stage === (step === "notice" ? "letter" : "final") ? entry("sent", { letter: step, reserve: c.figures.reserve }) : { refused: "invalid" };
}

export const scheduleOf = (c: Closure) => closingSchedule(c.figures, c);
