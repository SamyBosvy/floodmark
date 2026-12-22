import { Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Empty, PageHeader, PageLoading, Panel, Tag } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { useDesk } from "@/lib/desk/session";
import { SAVED_QUERIES, type SavedQuery } from "@/lib/desk/sql-library";

export const Route = createFileRoute("/_desk/sql")({
  head: () => ({ meta: [{ title: `${en.sql.title} · ${en.app.name}` }, { name: "description", content: en.sql.lead }] }),
  component: SqlPage,
});

type Row = Record<string, string | number | null>;

function SqlPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t("sql.title")} lead={t("sql.lead")} />
      <p className="mb-6 border-l-2 border-primary bg-card px-4 py-2 text-sm">{t("sql.noDoubleCount")}</p>
      <div className="space-y-8">
        {SAVED_QUERIES.map((q, i) => (
          <Panel key={q.id} title={`${i + 1}. ${t(`sql.q.${q.id}.title`)}`}>
            <div className="space-y-4 px-4 py-4">
              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("sql.question")}</h3>
                <p className="mt-1 text-sm">{t(`sql.q.${q.id}.question`)}</p>
              </div>
              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("sql.query")}</h3>
                <pre tabIndex={0} className="num mt-1 max-h-72 overflow-auto border bg-muted p-3 text-xs leading-relaxed">
                  {q.sql}
                </pre>
              </div>
              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("sql.result")}</h3>
                <Suspense fallback={<PageLoading />}>
                  <Result q={q} />
                </Suspense>
              </div>
            </div>
          </Panel>
        ))}
      </div>
    </>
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
  return (
    <div className="mt-1">
      {zero ? (
        <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <Tag level={data.length === 0 ? "safe" : "act"}>{t("sql.rows", { n: data.length })}</Tag>
          {t(data.length === 0 ? "sql.zeroOk" : "sql.zeroBad")} <span className="text-muted-foreground">{t("sql.mustBeZero")}</span>
        </p>
      ) : (
        <p className="num mb-2 text-xs text-muted-foreground">{t("sql.rows", { n: data.length })}</p>
      )}
      {data.length === 0 ? (
        zero ? null : (
          <Empty>{t("common.noRows")}</Empty>
        )
      ) : (
        <div className="max-h-96 overflow-auto border">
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
    </div>
  );
}
