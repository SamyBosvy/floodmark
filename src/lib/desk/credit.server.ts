import { todayUtc } from "@/lib/format";
import { audit, canPropose, canReview, type Actor } from "./actor.server";
import { creditReviews, decideEntry, submitEntry, type DecideCreditInput, type SubmitCreditInput } from "./credit-log";
import { loadAudit, loadPortfolio } from "./load";
import { fail, ok, type Result } from "./result";
import type { Db } from "./types";

/** Sends a credit review to whoever decides. The figures, the result and the standard terms are worked out here, not taken from the caller. */
export async function submitCredit(db: Db, actor: Actor, input: SubmitCreditInput): Promise<Result<{ id: string }>> {
  if (!canPropose(actor)) return fail("forbidden");
  const [p, log] = await Promise.all([loadPortfolio(db, actor.workspaceId), loadAudit(db, actor.workspaceId)]);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const id = crypto.randomUUID();
  const entry = submitEntry(id, v, creditReviews(log).find((r) => r.merchantId === v.m.id), input, todayUtc(), p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id });
}

export async function decideCredit(db: Db, actor: Actor, input: DecideCreditInput): Promise<Result<{ id: string }>> {
  const [p, log] = await Promise.all([loadPortfolio(db, actor.workspaceId), loadAudit(db, actor.workspaceId)]);
  const r = creditReviews(log).find((x) => x.id === input.reviewId);
  const v = p.merchants.find((x) => x.m.id === r?.merchantId);
  if (!r || !v) return fail("not_found");
  const entry = decideEntry({ id: actor.id, mayDecide: canReview(actor) }, v, r, input);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id: r.id });
}
