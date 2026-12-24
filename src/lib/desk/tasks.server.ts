import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { todayUtc } from "@/lib/format";
import { audit, canWorkDisputes, type Actor } from "./actor.server";
import { loadAudit } from "./load";
import { fail, ok, type Result } from "./result";
import { changeEntry, doneEntry, noteEntry, taskEntry, tasksOf, type AddTaskInput, type ChangeTaskInput, type Person, type Task } from "./task-log";
import type { Db } from "./types";

/** The caller's colleagues who can act on a task: everyone in the workspace with a role above Viewer. */
export async function listPeople(actor: Actor): Promise<Person[]> {
  const profiles = await supabaseAdmin.from("profiles").select("id, display_name").eq("workspace_id", actor.workspaceId).order("display_name");
  if (profiles.error) throw new Error(profiles.error.message);
  const roles = await supabaseAdmin.from("user_roles").select("user_id, role").in("user_id", profiles.data.map((p) => p.id));
  if (roles.error) throw new Error(roles.error.message);
  const able = new Set(roles.data.filter((r) => r.role !== "viewer").map((r) => r.user_id));
  return profiles.data.filter((p) => able.has(p.id)).map((p) => ({ id: p.id, name: p.display_name }));
}

/** Read with the caller's own session, so a merchant of another workspace is not found. */
async function merchant(db: Db, actor: Actor, id: string) {
  const { data, error } = await db.from("merchants").select("id, name").eq("id", id).eq("workspace_id", actor.workspaceId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
const findTask = async (db: Db, actor: Actor, id: string): Promise<Task | undefined> => tasksOf(await loadAudit(db, actor.workspaceId)).find((x) => x.id === id);

export async function addNote(db: Db, actor: Actor, input: { merchantId: string; note: string }): Promise<Result<null>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const m = await merchant(db, actor, input.merchantId);
  if (!m) return fail("not_found");
  await audit(actor, noteEntry(m, input.note));
  return ok(null);
}

export async function addTask(db: Db, actor: Actor, input: AddTaskInput): Promise<Result<{ owner: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const [m, people] = await Promise.all([merchant(db, actor, input.merchantId), listPeople(actor)]);
  const owner = people.find((x) => x.id === input.ownerId);
  if (!m || !owner) return fail("not_found");
  const entry = taskEntry(crypto.randomUUID(), input, owner, todayUtc());
  if (!entry) return fail("invalid");
  await audit(actor, entry);
  return ok({ owner: owner.name });
}

export async function changeTask(db: Db, actor: Actor, input: ChangeTaskInput): Promise<Result<{ owner: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const [task, people] = await Promise.all([findTask(db, actor, input.taskId), listPeople(actor)]);
  const owner = people.find((x) => x.id === input.ownerId);
  if (!task || !owner) return fail("not_found");
  const entry = changeEntry(task, owner, input.dueOn, todayUtc());
  if (!entry) return fail("invalid");
  await audit(actor, entry);
  return ok({ owner: owner.name });
}

export async function finishTask(db: Db, actor: Actor, input: { taskId: string }): Promise<Result<null>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const task = await findTask(db, actor, input.taskId);
  if (!task) return fail("not_found");
  const entry = doneEntry(task);
  if (!entry) return fail("invalid");
  await audit(actor, entry);
  return ok(null);
}
