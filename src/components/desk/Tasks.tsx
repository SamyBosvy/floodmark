import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { auditQuery } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import { NOTE_MAX, TASK_TITLE_MAX, latestDue, notesOf, usePeople, useTasks, type Task } from "@/lib/desk/tasks";
import { addDays } from "@/lib/format";
import { Empty, Panel, Tag } from "./bits";

interface Pick {
  id: string;
  name: string;
}

function OwnerSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const desk = useDesk();
  const people = usePeople();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="tap bg-card">
        <SelectValue placeholder={t("tasks.pickOwner")} />
      </SelectTrigger>
      <SelectContent>
        {people.map((x) => (
          <SelectItem key={x.id} value={x.id}>
            {x.id === desk.userId ? t("tasks.me", { name: x.name }) : x.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A new task. On a merchant's page the merchant is known; on the task list it is chosen here. */
export function TaskForm({ today, merchant, merchants }: { today: string; merchant?: Pick; merchants?: Pick[] }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const add = useDeskFn("addTask");
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(desk.userId ?? "");
  const [due, setDue] = useState(addDays(today, 7));
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const merchantId = merchant?.id ?? chosen;
  const ready = title.trim().length >= 3 && owner && merchantId && due >= today && due <= latestDue(today);
  const save = async () => {
    setBusy(true);
    const done = await act(() => add({ data: { merchantId, title, ownerId: owner, dueOn: due } }), { success: (r) => t("tasks.added", { owner: r.owner, date: f.date(due) }) });
    setBusy(false);
    if (done) setTitle("");
  };
  return (
    <form
      className="grid gap-3 border-b px-4 py-4 @md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void save();
      }}
    >
      <div className="space-y-1.5 @md:col-span-2">
        <Label htmlFor="task-title">{t("tasks.what")}</Label>
        <Input id="task-title" className="tap" value={title} maxLength={TASK_TITLE_MAX} placeholder={t("tasks.example")} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {merchants ? (
        <div className="space-y-1.5 @md:col-span-2">
          <Label htmlFor="task-merchant">{t("common.merchant")}</Label>
          <Select value={chosen} onValueChange={setChosen}>
            <SelectTrigger id="task-merchant" className="tap bg-card">
              <SelectValue placeholder={t("tasks.pickMerchant")} />
            </SelectTrigger>
            <SelectContent>
              {merchants.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="task-owner">{t("tasks.owner")}</Label>
        <OwnerSelect id="task-owner" value={owner} onChange={setOwner} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="task-due">{t("tasks.due")}</Label>
        <Input id="task-due" type="date" className="tap" min={today} max={latestDue(today)} value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <div className="@md:col-span-2">
        <Button type="submit" className="tap" disabled={busy || !ready}>
          {t("tasks.add")}
        </Button>
      </div>
    </form>
  );
}

function DueTag({ task, today }: { task: Task; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  if (task.done) return <Tag level="safe">{t("tasks.doneTag")}</Tag>;
  return <Tag level={task.dueOn < today ? "act" : task.dueOn === today ? "watch" : "neutral"}>{t(task.dueOn < today ? "tasks.late" : "tasks.dueWhen", { when: f.rel(task.dueOn, today) })}</Tag>;
}

/** One task: who, by when, and the two things that can happen to it. */
export function TaskRow({ task, today, merchantName }: { task: Task; today: string; merchantName?: string }) {
  const desk = useDesk();
  const can = permissions(desk).disputes;
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const finish = useDeskFn("finishTask");
  const change = useDeskFn("changeTask");
  const [editing, setEditing] = useState(false);
  const [owner, setOwner] = useState(task.ownerId);
  const [due, setDue] = useState(task.dueOn);
  const [busy, setBusy] = useState(false);
  const moved = due !== task.dueOn;
  const ready = (moved || owner !== task.ownerId) && (!moved || (due >= today && due <= latestDue(today)));
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="break-words font-medium">{task.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {merchantName ? (
              <>
                <Link to="/merchants/$merchantId" params={{ merchantId: task.merchantId }} search={{ tab: "notes" }} className="font-medium text-foreground underline underline-offset-4">
                  {merchantName}
                </Link>{" "}
                ·{" "}
              </>
            ) : null}
            {task.owner}
            {task.done ? ` · ${t("tasks.doneBy", { name: task.done.by, date: f.date(task.done.at) })}` : ` · ${f.date(task.dueOn)}`}
            {task.by !== task.owner ? ` · ${t("tasks.givenBy", { name: task.by })}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap">
          <DueTag task={task} today={today} />
          {can && !task.done ? (
            <>
              <Button type="button" variant="outline" className="tap" aria-expanded={editing} onClick={() => setEditing((x) => !x)}>
                {t("tasks.change")}
              </Button>
              <Button type="button" variant="outline" className="tap" disabled={busy} aria-label={t("tasks.finishLabel", { title: task.title })} onClick={() => run(() => act(() => finish({ data: { taskId: task.id } }), { success: t("tasks.finished") }))}>
                <Check className="size-4" aria-hidden="true" />
                {t("tasks.finish")}
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {editing && !task.done ? (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t pt-3">
          <div className="w-56 space-y-1.5">
            <Label htmlFor={`owner-${task.id}`}>{t("tasks.owner")}</Label>
            <OwnerSelect id={`owner-${task.id}`} value={owner} onChange={setOwner} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`due-${task.id}`}>{t("tasks.due")}</Label>
            <Input id={`due-${task.id}`} type="date" className="tap w-44" min={today} max={latestDue(today)} value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <Button
            type="button"
            className="tap"
            disabled={busy || !ready}
            onClick={() => run(async () => { if (await act(() => change({ data: { taskId: task.id, ownerId: owner, dueOn: due } }), { success: t("tasks.changed") })) setEditing(false); })}
          >
            {t("common.save")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** The merchant's own tab: what has to be done on the left, what is known on the right. */
export function NotesTab({ merchant, today }: { merchant: Pick; today: string }) {
  const desk = useDesk();
  const can = permissions(desk).disputes;
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const add = useDeskFn("addNote");
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const tasks = (useTasks(desk.workspaceId) ?? []).filter((x) => x.merchantId === merchant.id);
  const notes = notesOf(audit, merchant.id);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const done = await act(async () => {
      const r = await add({ data: { merchantId: merchant.id, note } });
      return r.ok ? { ok: true as const, data: true } : r;
    }, { success: t("tasks.noteAdded") });
    setBusy(false);
    if (done) setNote("");
  };
  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title={t("tasks.title")} hint={t("tasks.openCount", { n: tasks.filter((x) => !x.done).length })}>
          {can ? <TaskForm today={today} merchant={merchant} /> : null}
          {tasks.length ? (
            <ul className="divide-y">
              {tasks.map((x) => (
                <TaskRow key={`${x.id}-${x.ownerId}-${x.dueOn}`} task={x} today={today} />
              ))}
            </ul>
          ) : (
            <Empty>{t("tasks.noneHere")}</Empty>
          )}
        </Panel>
        <Panel title={t("tasks.notesTitle")} hint={t("tasks.noteCount", { n: notes.length })}>
          {can ? (
            <div className="space-y-1.5 border-b px-4 py-4">
              <Label htmlFor="note-text">{t("tasks.noteLabel")}</Label>
              <Textarea id="note-text" rows={3} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
              <Button type="button" className="tap mt-2" disabled={busy || note.trim().length < 3} onClick={save}>
                {t("tasks.addNote")}
              </Button>
            </div>
          ) : null}
          {notes.length ? (
            <ul className="divide-y">
              {notes.map((n) => (
                <li key={n.id} className="px-4 py-3 text-sm">
                  <p className="whitespace-pre-wrap break-words">{n.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {n.by} · {f.dateTime(n.at)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t("tasks.noNotes")}</Empty>
          )}
        </Panel>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t(can ? "tasks.permanent" : "tasks.cannot")}</p>
    </>
  );
}
