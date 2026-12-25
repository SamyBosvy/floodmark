import { addDays, todayUtc } from "@/lib/format";
import { audit, canPropose, canReview, type Actor } from "./actor.server";
import { loadAudit, loadDaily, loadPortfolio } from "./load";
import { fail, ok, type Result } from "./result";
import { openScamEntry, scamCasesOf, scamStepEntry, setAsideEntry, type OpenScamInput, type StepScamInput } from "./scam-log";
import type { Db } from "./types";

const who = (a: Actor) => ({ id: a.id, mayWork: canPropose(a), mayReview: canReview(a) });
const load = (db: Db, a: Actor) => Promise.all([loadPortfolio(db, a.workspaceId), loadAudit(db, a.workspaceId)]);
const month = (db: Db, merchantId: string) => loadDaily(db, merchantId, addDays(todayUtc(), -35));

/** The clock of an approval signal is read from the figures here, never taken from the caller. */
export async function openScam(db: Db, actor: Actor, input: OpenScamInput): Promise<Result<{ id: string }>> {
  const [p, log] = await load(db, actor);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const id = crypto.randomUUID();
  const entry = openScamEntry(id, who(actor), v, scamCasesOf(log), input, input.trigger === "approval" ? await month(db, v.m.id) : [], todayUtc(), new Date().toISOString());
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id });
}
export async function setAsideScam(db: Db, actor: Actor, input: { merchantId: string; reason: string }): Promise<Result<null>> {
  const p = await loadPortfolio(db, actor.workspaceId);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const entry = setAsideEntry(who(actor), v, input.reason, await month(db, v.m.id), todayUtc());
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok(null);
}
export async function stepScam(db: Db, actor: Actor, input: StepScamInput): Promise<Result<{ id: string }>> {
  const [p, log] = await load(db, actor);
  const c = scamCasesOf(log).find((x) => x.id === input.caseId);
  const v = p.merchants.find((x) => x.m.id === c?.merchantId);
  if (!c || !v) return fail("not_found");
  const entry = scamStepEntry(who(actor), v, c, input, new Date().toISOString());
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ id: c.id });
}
