import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS as demo } from "@/lib/desk/sandbox-actions";
import { auditQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, settingChangesQuery } from "@/lib/desk/queries";
import { demoDesk } from "@/lib/desk/session";
import { changeEntry, doneEntry, notesOf, taskEntry, tasksOf } from "@/lib/desk/task-log";
import { DEMO_WORKSPACE_ID as WS, type AuditRow, type DemoRole } from "@/lib/desk/types";
import { Route as MerchantRoute } from "@/routes/_desk.merchants.$merchantId";
import { Route as TasksRoute } from "@/routes/_desk.tasks";
import { openScreen, portfolio } from "./desk-fixture";

const TODAY = "2026-12-22";
let qc: QueryClient;
const as = (role: DemoRole) => ({ qc, desk: demoDesk(role) });
const log = () => qc.getQueryData(auditQuery(WS).queryKey) as AuditRow[];
beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(portfolioQuery(WS).queryKey, portfolio());
  for (const q of [decisionsQuery, disputesQuery, evidenceQuery, draftsQuery, auditQuery, settingChangesQuery]) qc.setQueryData(q(WS).queryKey as readonly unknown[], []);
});
const add = (over: Partial<Parameters<typeof demo.addTask>[1]> = {}, role: DemoRole = "risk_lead") => demo.addTask(as(role), { merchantId: "fjord", title: "Ask for bank statements", ownerId: "demo:risk_analyst", dueOn: "2026-12-29", ...over });

describe("tasks and notes live in the log", () => {
  it("is given, handed over, moved and finished, and every step is on record", async () => {
    expect(await add()).toEqual({ ok: true, data: { owner: "Inès Carvalho" } });
    const [task] = tasksOf(log());
    expect(task).toMatchObject({ title: "Ask for bank statements", owner: "Inès Carvalho", dueOn: "2026-12-29", by: "Tomasz Wrona", done: null });
    expect((await demo.changeTask(as("risk_analyst"), { taskId: task!.id, ownerId: "demo:disputes_specialist", dueOn: "2027-01-05" })).ok).toBe(true);
    expect(log()[0]).toMatchObject({ action: "task.changed", before: { owner: "Inès Carvalho", due_on: "2026-12-29" }, after: { owner: "Aoife Brennan", due_on: "2027-01-05" } });
    expect((await demo.finishTask(as("disputes_specialist"), { taskId: task!.id })).ok).toBe(true);
    expect(tasksOf(log())[0]).toMatchObject({ owner: "Aoife Brennan", done: { by: "Aoife Brennan" } });
    expect(await demo.finishTask(as("disputes_specialist"), { taskId: task!.id })).toMatchObject({ ok: false, error: "invalid" });
    expect(log().map((a) => a.action)).toEqual(["task.done", "task.changed", "task.added"]);
  });
  it("refuses a past date, a stranger, an unknown merchant and a viewer", async () => {
    expect(await add({ dueOn: "2026-12-21" })).toMatchObject({ error: "invalid" });
    expect(await add({ dueOn: "2028-12-21" })).toMatchObject({ error: "invalid" });
    expect(await add({ ownerId: "someone" })).toMatchObject({ error: "not_found" });
    expect(await add({ merchantId: "nobody" })).toMatchObject({ error: "not_found" });
    expect(await add({}, "auditor")).toMatchObject({ error: "forbidden" });
    expect(await demo.addNote(as("auditor"), { merchantId: "fjord", note: "Hello there" })).toMatchObject({ error: "forbidden" });
    expect(log()).toEqual([]);
  });
  it("an overdue task can be handed over without moving its date", () => {
    const old = taskEntry("t1", { merchantId: "fjord", title: "Call them", ownerId: "a", dueOn: "2026-12-01" }, { id: "a", name: "A" }, "2026-11-20")!;
    const row = { ...old, id: 1, at: "2026-11-20T08:00:00Z", actor_name: "A", actor_role: "risk_analyst", actor_id: "a", entity_id: old.entityId, merchant_id: "fjord", before: null, reason: null } as unknown as AuditRow;
    const [task] = tasksOf([row]);
    expect(changeEntry(task!, { id: "b", name: "B" }, "2026-12-01", TODAY)).toMatchObject({ after: { owner: "B" } });
    expect(changeEntry(task!, { id: "a", name: "A" }, "2026-12-01", TODAY)).toBeNull();
    expect(changeEntry(task!, { id: "a", name: "A" }, "2026-12-02", TODAY)).toBeNull();
    expect(doneEntry(task!)).toMatchObject({ action: "task.done", after: { task: "t1" } });
  });
  it("a note keeps its author, and shows on its own merchant only", async () => {
    await demo.addNote(as("risk_analyst"), { merchantId: "fjord", note: "  Owner prefers calls  " });
    expect(notesOf(log(), "fjord")).toMatchObject([{ text: "Owner prefers calls", by: "Inès Carvalho" }]);
    expect(notesOf(log(), "lumen")).toEqual([]);
  });
});

it("adds a note and a task on the merchant's page, then ticks the task off", async () => {
  openScreen(MerchantRoute, "merchants/fjord", {}, { tab: "notes" }, "risk_analyst", "merchants/$merchantId");
  fireEvent.change(await screen.findByLabelText("What has to be done"), { target: { value: "Check delivery dates" } });
  fireEvent.click(screen.getByText("Add the task"));
  const row = (await screen.findByText("Check delivery dates")).closest("li")!;
  expect(row).toHaveTextContent("Inès Carvalho");
  fireEvent.change(screen.getByLabelText(/What should a colleague know/), { target: { value: "Peak season is June" } });
  fireEvent.click(screen.getByText("Add the note"));
  expect(await screen.findByText("Peak season is June")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "Mark as done: Check delivery dates" }));
  await vi.waitFor(() => expect(tasksOf(sandbox.get().audit)[0]?.done).not.toBeNull());
});

it("the task list opens on the visitor's own tasks", async () => {
  await add();
  await add({ title: "Read the contract", ownerId: "demo:risk_lead" });
  const rows = sandbox.get().audit;
  const { qc: q } = openScreen(TasksRoute, "tasks", {}, {}, "risk_analyst");
  q.setQueryData(auditQuery(WS).queryKey, rows);
  expect(await screen.findByText("Ask for bank statements")).toBeInTheDocument();
  expect(screen.queryByText("Read the contract")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Everyone/ }));
  expect(await screen.findByText("Read the contract")).toBeInTheDocument();
});

it("the figures that come from another desk link to the matching list there", async () => {
  openScreen(MerchantRoute, "merchants/fjord", {}, {}, "risk_analyst", "merchants/$merchantId");
  // Fjord is KYC tier High with a health score of 80.
  expect(await screen.findByRole("link", { name: /from KYC Desk/ })).toHaveAttribute("href", "https://kycdesk.samybosvy.com/cases?risk=high");
  expect(screen.getByRole("link", { name: /from Vitals/ })).toHaveAttribute("href", "https://vitals.samybosvy.com/demo/accounts?band=green");
});
