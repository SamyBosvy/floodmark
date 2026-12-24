import { addDays } from "@/lib/format";
import {
  ACCOUNT_BASES, CREDIT_CONDITIONS, CREDIT_OUTCOMES, CREDIT_RULES, MONEY_FIELDS, SEATS, accountsProblem, assessCredit, creditAuthority, needsCredit, quorate, standardReserve,
  type Band, type CreditAccounts, type CreditCondition, type CreditGrade, type CreditOutcome, type CreditResult, type Seat, type Thresholds,
} from "@/lib/risk";
import type { MerchantView } from "./portfolio";
import type { AuditRow } from "./types";

/** The desk's own figures on the day of the review. They are kept with it, so the memo reads the same later. */
export interface CreditFigures {
  on: string;
  band: Band;
  ead: number;
  reserveHeld: number;
  uncovered: number;
  cardSalesYear: number;
}
export interface CreditReview {
  id: string;
  merchantId: string;
  by: string;
  byId: string;
  at: string;
  accounts: CreditAccounts;
  figures: CreditFigures;
  grade: CreditGrade;
  /** What the rules would ask for, and what the analyst recommends. */
  standard: number;
  reserve: number;
  conditions: CreditCondition[];
  reason: string;
  decision: { outcome: CreditOutcome; by: string; at: string; seats: Seat[]; reason: string } | null;
}
export interface SubmitCreditInput {
  merchantId: string;
  accounts: CreditAccounts;
  reserve: number;
  conditions: CreditCondition[];
  reason: string;
}
export interface DecideCreditInput {
  reviewId: string;
  outcome: CreditOutcome;
  seats: Seat[];
  reason: string;
}
export const CREDIT_REASON_MIN = 20;

export const creditFigures = (v: MerchantView, today: string): CreditFigures => ({
  on: today,
  band: v.band,
  ead: Math.round(v.exposure.ead),
  reserveHeld: Math.round(v.exposure.reserveHeld),
  uncovered: Math.round(v.exposure.uncovered),
  cardSalesYear: Math.round((v.metrics.card_sales_90 / 90) * 365),
});
export const assess = (accounts: CreditAccounts, f: CreditFigures): CreditResult => assessCredit(accounts, { uncovered: f.uncovered, cardSalesYear: f.cardSalesYear, today: f.on });

type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields => (x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {});
const among = <T extends string>(all: readonly T[], x: unknown): T[] => (Array.isArray(x) ? all.filter((a) => x.includes(a)) : []);

/** Every credit review on record, newest first. The log is the only store, so neither the accounts nor the decision can be changed afterwards. */
export function creditReviews(audit: readonly AuditRow[]): CreditReview[] {
  const map = new Map<string, CreditReview>();
  for (const r of [...audit].filter((x) => x.action.startsWith("credit.")).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const a = fields(r.after);
    const id = typeof a["review"] === "string" ? a["review"] : "";
    if (!id || !r.merchant_id) continue;
    const old = map.get(id);
    if (r.action === "credit.submitted" && !old) {
      const accounts = fields(a["accounts"]) as unknown as CreditAccounts;
      const figures = fields(a["figures"]) as unknown as CreditFigures;
      if (MONEY_FIELDS.some((k) => typeof accounts[k] !== "number") || !ACCOUNT_BASES.includes(accounts.basis) || typeof figures.ead !== "number") continue;
      map.set(id, { id, merchantId: r.merchant_id, by: r.actor_name, byId: r.actor_id ?? "", at: r.at, accounts, figures, grade: a["grade"] as CreditGrade, standard: Number(a["standard"]), reserve: Number(a["reserve_asked"]), conditions: among(CREDIT_CONDITIONS, a["conditions"]), reason: r.reason ?? "", decision: null });
    } else if (r.action === "credit.decided" && old && !old.decision) {
      const [outcome] = among(CREDIT_OUTCOMES, [a["outcome"]]);
      if (outcome) old.decision = { outcome, by: r.actor_name, at: r.at, seats: among(SEATS, a["seats"]), reason: r.reason ?? "" };
    }
  }
  return [...map.values()].sort((a, b) => b.at.localeCompare(a.at));
}

export type CreditState = "needed" | "waiting" | "deferred" | "declined" | "expired" | "valid" | "none";
/** Until when an approved review counts. */
export const validUntil = (r: CreditReview): string | null => (r.decision?.outcome === "approved" ? addDays(r.decision.at.slice(0, 10), CREDIT_RULES.validDays[r.figures.band]) : null);
export function creditState(v: MerchantView, latest: CreditReview | undefined, today: string): CreditState {
  if (latest && !latest.decision) return "waiting";
  if (latest?.decision && latest.decision.outcome !== "approved") return latest.decision.outcome;
  const until = latest ? validUntil(latest) : null;
  if (until && until >= today) return "valid";
  return !needsCredit(v.band, v.exposure.ead) ? "none" : until ? "expired" : "needed";
}

export type CreditRefusal = "invalid" | "forbidden";
type Entry = { action: string; entity: string; entityId: string; merchantId: string; after: object; reason: string };
export function submitEntry(id: string, v: MerchantView, latest: CreditReview | undefined, input: SubmitCreditInput, today: string, t: Thresholds): { refused: CreditRefusal } | Entry {
  const figures = creditFigures(v, today);
  if (v.m.status !== "active" || (latest && !latest.decision) || accountsProblem(input.accounts, today) || input.reason.trim().length < CREDIT_REASON_MIN) return { refused: "invalid" };
  if (!Number.isFinite(input.reserve) || input.reserve < 0 || input.reserve > Math.max(figures.ead, figures.reserveHeld) * 1.5) return { refused: "invalid" };
  const { grade } = assess(input.accounts, figures);
  const standard = standardReserve(grade, figures, t.coverage);
  return {
    action: "credit.submitted",
    entity: "credit",
    entityId: v.m.name,
    merchantId: v.m.id,
    after: { review: id, accounts: input.accounts, figures, grade, standard, reserve_asked: Math.round(input.reserve), conditions: among(CREDIT_CONDITIONS, input.conditions) },
    reason: input.reason.trim(),
  };
}
/** Up to the limit one Risk Lead decides. Above it the lead records what the committee decided, and who sat on it. */
export function decideEntry(who: { id: string; mayDecide: boolean }, v: MerchantView, r: CreditReview, input: DecideCreditInput): { refused: CreditRefusal } | Entry {
  if (!who.mayDecide) return { refused: "forbidden" };
  if (r.byId === who.id) return { refused: "forbidden" };
  const committee = creditAuthority(r.figures.ead) === "committee";
  if (r.decision || input.reason.trim().length < CREDIT_REASON_MIN || (committee && !quorate(input.seats))) return { refused: "invalid" };
  return { action: "credit.decided", entity: "credit", entityId: v.m.name, merchantId: v.m.id, after: { review: r.id, outcome: input.outcome, seats: committee ? among(SEATS, input.seats) : [] }, reason: input.reason.trim() };
}
