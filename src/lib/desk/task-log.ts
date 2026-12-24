import { addDays } from "@/lib/format";
import type { AuditRow } from "./types";

/**
 * Notes and tasks have no table: each one is an entry in the append-only log, and what a task looks like now follows
 * from its entries. So nothing written can be edited or removed, and who did what is always on record.
 */
export const TASK_TITLE_MAX = 160;
export const NOTE_MAX = 2000;
/** The furthest due date, so a slip of the keyboard does not hide a task for years. */
export const latestDue = (today: string) => addDays(today, 365);

export interface Note {
  id: number;
  merchantId: string;
  text: string;
  by: string;
  at: string;
}
export interface Task {
  id: string;
  merchantId: string;
  title: string;
  ownerId: string;
  owner: string;
  dueOn: string;
  by: string;
  at: string;
  done: { by: string; at: string } | null;
}
export interface Person {
  id: string;
  name: string;
}

const text = (v: unknown) => (typeof v === "string" ? v : null);
const fields = (r: AuditRow) => (typeof r.after === "object" && r.after !== null && !Array.isArray(r.after) ? (r.after as Record<string, unknown>) : {});
const inOrder = (audit: readonly AuditRow[]) => [...audit].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);

/** Newest first. */
export function notesOf(audit: readonly AuditRow[], merchantId: string): Note[] {
  return inOrder(audit.filter((r) => r.action === "note.added" && r.merchant_id === merchantId))
    .reverse()
    .map((r) => ({ id: r.id, merchantId, text: r.reason ?? "", by: r.actor_name, at: r.at }));
}

/** Open tasks by due date, then the finished ones, latest first. An entry about a task nobody added is ignored. */
export function tasksOf(audit: readonly AuditRow[]): Task[] {
  const map = new Map<string, Task>();
  for (const r of inOrder(audit.filter((x) => x.action.startsWith("task.")))) {
    const a = fields(r);
    const id = text(a["task"]);
    if (!id || !r.merchant_id) continue;
    const old = map.get(id);
    const [ownerId, owner, dueOn] = [text(a["owner_id"]), text(a["owner"]), text(a["due_on"])];
    if (r.action === "task.added" && !old && ownerId && owner && dueOn) map.set(id, { id, merchantId: r.merchant_id, title: r.entity_id ?? "", ownerId, owner, dueOn, by: r.actor_name, at: r.at, done: null });
    else if (r.action === "task.changed" && old && !old.done) map.set(id, { ...old, ownerId: ownerId ?? old.ownerId, owner: owner ?? old.owner, dueOn: dueOn ?? old.dueOn });
    else if (r.action === "task.done" && old && !old.done) map.set(id, { ...old, done: { by: r.actor_name, at: r.at } });
  }
  return [...map.values()].sort((a, b) => {
    if (a.done || b.done) return a.done && b.done ? b.done.at.localeCompare(a.done.at) : a.done ? 1 : -1;
    return a.dueOn.localeCompare(b.dueOn) || a.at.localeCompare(b.at);
  });
}

export interface AddTaskInput {
  merchantId: string;
  title: string;
  ownerId: string;
  dueOn: string;
}
export interface ChangeTaskInput {
  taskId: string;
  ownerId: string;
  dueOn: string;
}

/** The log entries, built in one place so the server and the demo write the same thing. Null when the input is not acceptable. */
export const noteEntry = (m: { id: string; name: string }, note: string) => ({ action: "note.added", entity: "note", entityId: m.name, merchantId: m.id, reason: note.trim() });
export function taskEntry(id: string, input: AddTaskInput, owner: Person, today: string) {
  if (input.dueOn < today || input.dueOn > latestDue(today)) return null;
  return { action: "task.added", entity: "task", entityId: input.title.trim(), merchantId: input.merchantId, after: { task: id, owner_id: owner.id, owner: owner.name, due_on: input.dueOn } };
}
export function changeEntry(task: Task, owner: Person, dueOn: string, today: string) {
  const [moved, handed] = [dueOn !== task.dueOn, owner.id !== task.ownerId];
  if (task.done || (!moved && !handed) || (moved && (dueOn < today || dueOn > latestDue(today)))) return null;
  return {
    action: "task.changed",
    entity: "task",
    entityId: task.title,
    merchantId: task.merchantId,
    before: { ...(handed ? { owner: task.owner } : {}), ...(moved ? { due_on: task.dueOn } : {}) },
    after: { task: task.id, ...(handed ? { owner_id: owner.id, owner: owner.name } : {}), ...(moved ? { due_on: dueOn } : {}) },
  };
}
export const doneEntry = (task: Task) => (task.done ? null : { action: "task.done", entity: "task", entityId: task.title, merchantId: task.merchantId, after: { task: task.id } });
