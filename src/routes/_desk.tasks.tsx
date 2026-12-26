import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Empty, PageHeader, Panel } from "@/components/desk/bits";
import { TaskForm, TaskRow } from "@/components/desk/Tasks";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { tasksOf } from "@/lib/desk/tasks";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/tasks")({
  validateSearch: z.object({ show: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.tasks.title} · ${en.app.name}` }, { name: "description", content: en.tasks.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery]),
  component: TasksPage,
});

const SHOWS = ["mine", "all", "done"] as const;

/** Every task of the desk in one list, whichever merchant it is about. */
function TasksPage() {
  const desk = useDesk();
  const can = permissions(desk).disputes;
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const tasks = tasksOf(audit);
  const names = new Map(p.merchants.map((v) => [v.m.id, v.m.name]));
  const lists = { mine: tasks.filter((x) => !x.done && x.ownerId === desk.userId), all: tasks.filter((x) => !x.done), done: tasks.filter((x) => x.done) };
  // A viewer owns no tasks, so their list starts with everyone's.
  const show = SHOWS.find((x) => x === search.show) ?? (can ? "mine" : "all");
  const rows = lists[show];
  // Counted on the list in view, so the line never contradicts the rows under it.
  const late = show === "done" ? 0 : rows.filter((x) => x.dueOn < p.today).length;
  return (
    <>
      <PageHeader title={t("tasks.title")} lead={t("tasks.lead")} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <div role="group" aria-label={t("tasks.title")} className="inline-flex border">
              {SHOWS.map((x) => (
                <button key={x} type="button" aria-pressed={x === show} onClick={() => navigate({ to: ".", search: { show: x }, replace: true })} className={cn("tap px-3 text-sm font-medium", x === show ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
                  {t(`tasks.show.${x}`)} ({lists[x].length})
                </button>
              ))}
            </div>
            {late > 0 ? <p className="text-sm font-medium text-act">{t("tasks.lateCount", { n: late })}</p> : null}
          </div>
          {rows.length ? (
            <ul className="divide-y">
              {rows.map((x) => (
                <TaskRow key={`${x.id}-${x.ownerId}-${x.dueOn}`} task={x} today={p.today} merchantName={names.get(x.merchantId) ?? "–"} />
              ))}
            </ul>
          ) : (
            <Empty>{t(`tasks.empty.${show}`)}</Empty>
          )}
        </Panel>
        {can ? (
          <Panel title={t("tasks.newTitle")}>
            <TaskForm today={p.today} merchants={p.merchants.map((v) => ({ id: v.m.id, name: v.m.name })).sort((a, b) => a.name.localeCompare(b.name))} />
            <p className="px-4 py-3 text-xs text-muted-foreground">{t("tasks.permanent")}</p>
          </Panel>
        ) : (
          <p className="text-sm text-muted-foreground">{t("tasks.cannot")}</p>
        )}
      </div>
    </>
  );
}
