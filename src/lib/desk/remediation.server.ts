import { addDays, todayUtc } from "@/lib/format";
import { TREND_WEEKS } from "@/lib/risk";
import { audit, canReview, canWorkDisputes, type Actor } from "./actor.server";
import { loadAudit, loadDaily, loadDisputes, loadPortfolio } from "./load";
import { merchantDisputes, planStepEntry, plansOf, startOf, startPlanEntry, type PlanStepInput, type StartPlanInput } from "./remediation-log";
import { fail, ok, type Result } from "./result";
import type { Db } from "./types";

const who = (a: Actor) => ({ id: a.id, mayWork: canWorkDisputes(a), mayReview: canReview(a) });
const load = (db: Db, a: Actor) => Promise.all([loadPortfolio(db, a.workspaceId), loadAudit(db, a.workspaceId), loadDisputes(db, a.workspaceId)]);
const year = (db: Db, merchantId: string, today: string) => loadDaily(db, merchantId, addDays(today, -7 * TREND_WEEKS - 30));

/** The ratios a plan starts from are counted here, never taken from the caller. */
export async function startPlan(db: Db, actor: Actor, input: StartPlanInput): Promise<Result<{ id: string }>> {
  const [p, log, disputes] = await load(db, actor);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const today = todayUtc();
  const start = startOf(await year(db, v.m.id, today), merchantDisputes(disputes, v.m.id), today);
  const id = crypto.randomUUID();
  const entry = startPlanEntry(id, who(actor), v, plansOf(log).some((x) => x.merchantId === v.m.id && !x.ended), input, start, today, p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id });
}

export async function stepPlan(db: Db, actor: Actor, input: PlanStepInput): Promise<Result<{ id: string }>> {
  const [p, log, disputes] = await load(db, actor);
  const plan = plansOf(log).find((x) => x.id === input.planId);
  const v = p.merchants.find((x) => x.m.id === plan?.merchantId);
  if (!plan || !v) return fail("not_found");
  const today = todayUtc();
  const entry = planStepEntry(who(actor), v, plan, input, input.step === "end" ? await year(db, v.m.id, today) : [], disputes, today, p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id: plan.id });
}
