import { todayUtc } from "@/lib/format";
import { audit, canPropose, canReview, type Actor } from "./actor.server";
import { closureStepEntry, closuresOf, isOver, openDisputeValue, planClosureEntry, stageOf, withReserveOf, type PlanClosureInput, type StepClosureInput } from "./closure-log";
import { loadAudit, loadDisputes, loadPortfolio } from "./load";
import { fail, ok, type Result } from "./result";
import type { Db } from "./types";

const who = (a: Actor) => ({ id: a.id, mayPropose: canPropose(a), mayReview: canReview(a) });
const load = (db: Db, a: Actor) => Promise.all([loadPortfolio(db, a.workspaceId), loadAudit(db, a.workspaceId), loadDisputes(db, a.workspaceId)]);

export async function planClosure(db: Db, actor: Actor, input: PlanClosureInput): Promise<Result<{ id: string }>> {
  const [p, log, disputes] = await load(db, actor);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const today = todayUtc();
  const running = closuresOf(log).find((c) => c.merchantId === v.m.id && !isOver(stageOf(withReserveOf(c, v, today), v, today, openDisputeValue(disputes, v.m.id))));
  const id = crypto.randomUUID();
  const entry = planClosureEntry(id, who(actor), v, running, input, today);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id });
}

/** The amount of a release is worked out here from the plan and today's open disputes. The caller only asks for the step. */
export async function stepClosure(db: Db, actor: Actor, input: StepClosureInput): Promise<Result<{ id: string }>> {
  const [p, log, disputes] = await load(db, actor);
  const c = closuresOf(log).find((x) => x.id === input.closureId);
  const v = p.merchants.find((x) => x.m.id === c?.merchantId);
  if (!c || !v) return fail("not_found");
  const entry = closureStepEntry(who(actor), v, c, input, todayUtc(), openDisputeValue(disputes, v.m.id));
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id: c.id });
}
