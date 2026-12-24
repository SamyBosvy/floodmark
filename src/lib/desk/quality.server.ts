import { audit, canPropose, canReview, type Actor } from "./actor.server";
import { loadAudit, loadDecisions } from "./load";
import { agreeEntry, handlersOf, qualityOf, scoreEntry, type QualityInput } from "./quality-log";
import { fail, ok, type Result } from "./result";
import type { Db, DisputeRow } from "./types";

/** Records one reviewer's marks, or what two reviewers agreed. The rules are the ones the demo uses, checked again here. */
export async function recordQuality(db: Db, actor: Actor, kind: "score" | "agree", input: QualityInput): Promise<Result<{ ref: string }>> {
  const [found, decisions, log] = await Promise.all([
    db.from("v_disputes").select("*").eq("id", input.disputeId).eq("workspace_id", actor.workspaceId).maybeSingle(),
    loadDecisions(db, actor.workspaceId),
    loadAudit(db, actor.workspaceId),
  ]);
  if (found.error || !found.data) return fail("not_found");
  const d = found.data as unknown as DisputeRow;
  const who = { id: actor.id, name: actor.name, mayScore: canPropose(actor), mayAgree: canReview(actor) };
  const rec = qualityOf(log).get(d.ref);
  const entry = kind === "score" ? scoreEntry(who, d, rec, handlersOf(d, decisions, log), input.marks, input.note) : agreeEntry(who, d, rec, input.marks, input.note);
  if ("refused" in entry) return fail(entry.refused);
  await audit(actor, entry);
  return ok({ ref: d.ref });
}
