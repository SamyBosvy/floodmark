import { Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader, PageLoading, Panel, Tag } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { useDesk } from "@/lib/desk/session";
import { SAVED_QUERIES, type SavedQuery } from "@/lib/desk/sql-library";
import { sqlTokens, type SqlTokenKind } from "@/lib/desk/sql-tokens";
import { downloadText, toCsv } from "@/lib/download";
import { todayUtc } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/sql")({
  validateSearch: z.object({ q: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.sql.title} · ${en.app.name}` }, { name: "description", content: en.sql.lead }] }),
  component: SqlPage,
});

type Row = Record<string, string | number | null>;

const TOKEN: Record<SqlTokenKind, string> = {
  keyword: "font-medium text-primary",
  function: "text-watch",
  string: "text-safe",
  number: "text-act",
  parameter: "text-act",
  comment: "text-muted-foreground",
  text: "",
};

function SqlPage() {
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const at = Math.max(0, SAVED_QUERIES.findIndex((x) => x.id === search.q));
  const q = SAVED_QUERIES[at] as SavedQuery;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(q.sql);
      toast.success(t("common.copied"));
    } catch {
      toast.error(t("common.copyFailed"));
    }
  };
  return (
    <>
      <PageHeader title={t("sql.title")} lead={t("sql.lead")} />
      <div className="grid gap-6 xl:grid-cols-[16rem_minmax(0,1fr)]">
        <div role="tablist" aria-orientation="vertical" aria-label={t("sql.title")} className="grid self-start border bg-card sm:grid-cols-2 xl:grid-cols-1 xl:divide-y">
          {SAVED_QUERIES.map((x, i) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              id={`tab-${x.id}`}
              aria-selected={x.id === q.id}
              aria-controls="sql-panel"
              onClick={() => navigate({ to: ".", search: i === 0 ? {} : { q: x.id }, replace: true, resetScroll: false })}
              className={cn("tap grid w-full grid-cols-[1.25rem_minmax(0,1fr)] gap-2 border-l-2 border-transparent px-3 py-2.5 text-left text-sm hover:bg-accent", x.id === q.id && "border-primary bg-accent font-medium")}
            >
              <span className="num text-muted-foreground">{i + 1}</span>
              {t(`sql.q.${x.id}.title`)}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="sql-panel" aria-labelledby={`tab-${q.id}`} className="min-w-0 space-y-6">
          <h2 className="text-lg font-semibold leading-snug">{t(`sql.q.${q.id}.question`)}</h2>
          <div className="grid items-start gap-6 2xl:grid-cols-2" data-tour="sql-result">
          <Suspense fallback={<PageLoading />}>
            <Result key={q.id} q={q} />
          </Suspense>
          <Panel
            title={t("sql.query")}
            hint={t("sql.noDoubleCount")}
            actions={
              <Button type="button" variant="outline" className="tap shrink-0" onClick={copy}>
                {t("sql.copy")}
              </Button>
            }
          >
            <pre tabIndex={0} aria-label={t("sql.query")} className="num max-h-[32rem] overflow-auto bg-muted p-4 text-xs leading-relaxed">
              {sqlTokens(q.sql).map((x, i) => (
                <span key={i} className={TOKEN[x.kind]}>
                  {x.text}
                </span>
              ))}
            </pre>
          </Panel>
          </div>
        </div>
      </div>
    </>
  );
}

/** What each result shows as bars: one figure per row. The control query has none, because it must return nothing. */
const CHART: Partial<Record<SavedQuery["id"], { name: string; value: string }>> = {
  ratio_by_month: { name: "merchant", value: "ratio" },
  largest_uncovered: { name: "merchant", value: "uncovered_eur" },
  win_rate_by_reason: { name: "reason", value: "win_rate" },
  band_vs_failed: { name: "band", value: "failed_share" },
};
const BARS = 10;

function Bars({ q, rows, cell }: { q: SavedQuery; rows: Row[]; cell: (row: Row, c: SavedQuery["columns"][number]) => string }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const chart = CHART[q.id];
  const name = q.columns.find((c) => c.name === chart?.name);
  const value = q.columns.find((c) => c.name === chart?.value);
  if (!name || !value) return null;
  // The monthly query lists many months: the chart shows the latest one.
  const month = q.id === "ratio_by_month" ? rows[0]?.["month"] : undefined;
  const shown = rows.filter((r) => r[value.name] !== null && (month === undefined || r["month"] === month)).slice(0, BARS);
  const max = Math.max(...shown.map((r) => Number(r[value.name])), 0);
  if (shown.length === 0 || max <= 0) return null;
  return (
    <figure className="border-b px-4 py-4">
      <figcaption className="mb-3 text-xs font-medium text-muted-foreground">
        {td(`sql.col.${value.name}`)}
        {month ? ` · ${f.month(String(month))}` : ""}
        {month && shown.length === BARS ? ` · ${t("sql.highest", { n: BARS })}` : ""}
      </figcaption>
      <ul className="space-y-1.5 text-sm">
        {shown.map((r, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_5.5rem] items-center gap-3">
            <span>{cell(r, name)}</span>
            <span className="h-4" aria-hidden="true">
              <span className="block h-full rounded-r-sm bg-water" style={{ width: `${(Number(r[value.name]) / max) * 100}%` }} />
            </span>
            <span className="num text-right">{cell(r, value)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function Result({ q }: { q: SavedQuery }) {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const { data } = useSuspenseQuery({
    queryKey: ["sql", q.id, desk.workspaceId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: rows, error } = await supabase.rpc(q.fn as "q_win_rate_by_reason", { p_ws: desk.workspaceId });
      if (error) throw new Error(error.message);
      return (rows ?? []) as unknown as Row[];
    },
  });
  const cell = (row: Row, c: SavedQuery["columns"][number]) => {
    const v = row[c.name];
    if (v === null || v === undefined) return "–";
    if (c.format === "eur") return f.eur(Number(v));
    if (c.format === "pct") return f.pct(Number(v), 2);
    if (c.format === "num") return f.num(Number(v));
    if (c.format === "month") return f.month(String(v));
    if (c.name === "reason") return td(`disputeReason.${v}`);
    if (c.name === "status") return td(`decisionStatus.${v}`);
    return String(v);
  };
  const zero = q.id === "maker_equals_checker";
  // The file holds the values as the database returned them, not rounded for reading.
  const csv = () => downloadText(`floodmark-${q.id.replaceAll("_", "-")}-${todayUtc()}.csv`, toCsv(q.columns.map((c) => c.name), data.map((row) => q.columns.map((c) => row[c.name]))), "text/csv");
  return (
    <Panel
      title={t("sql.result")}
      hint={t("sql.rows", { n: data.length })}
      {...(data.length > 0
        ? {
            actions: (
              <Button type="button" variant="outline" className="tap shrink-0" onClick={csv}>
                {t("common.exportCsv")}
              </Button>
            ),
          }
        : {})}
    >
      {zero ? (
        <p className="flex flex-wrap items-center gap-2 px-4 py-4 text-sm">
          <Tag level={data.length === 0 ? "safe" : "act"}>{t("sql.rows", { n: data.length })}</Tag>
          {t(data.length === 0 ? "sql.zeroOk" : "sql.zeroBad")} <span className="text-muted-foreground">{t("sql.mustBeZero")}</span>
        </p>
      ) : (
        <Bars q={q} rows={data} cell={cell} />
      )}
      {data.length === 0 ? (
        zero ? null : (
          <Empty>{t("common.noRows")}</Empty>
        )
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                {q.columns.map((c) => (
                  <th key={c.name} className={`px-3 py-2 font-medium ${c.format === "text" || c.format === "month" ? "" : "text-right"}`}>
                    {td(`sql.col.${c.name}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.map((row, i) => (
                <tr key={i}>
                  {q.columns.map((c) => (
                    <td key={c.name} className={`px-3 py-1.5 ${c.format === "text" || c.format === "month" ? "" : "num text-right"}`}>
                      {cell(row, c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
