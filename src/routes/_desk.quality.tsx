import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { QualityCaseFile, QualityResults, type SampleCase } from "@/components/desk/Quality";
import { useRowKeys } from "@/hooks/use-row-keys";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, decisionsQuery, disputesQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { caseStatus, isFinished, monthOf, qualityOf, settledMarks } from "@/lib/desk/quality-log";
import { loadQualityExamples } from "@/lib/desk/sandbox-actions";
import { permissions, useDesk } from "@/lib/desk/session";
import type { EvidenceRow } from "@/lib/desk/types";
import { checkEvidence, drawSample, flagsOf, scoreOf, winRateByReason } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/quality")({
  validateSearch: z.object({ view: z.string().optional(), month: z.string().optional(), d: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.quality.title} · ${en.app.name}` }, { name: "description", content: en.quality.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, disputesQuery, evidenceQuery, decisionsQuery, auditQuery]),
  component: QualityPage,
});

/** The last three finished months, newest first: a month still running would change its own sample. */
function pastMonths(today: string): string[] {
  const [y = 0, m = 1] = today.split("-").map(Number);
  return [1, 2, 3].map((back) => new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 7));
}

function QualityPage() {
  const desk = useDesk();
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const ws = desk.workspaceId;
  const { data: p } = useSuspenseQuery(portfolioQuery(ws));
  const { data: disputes } = useSuspenseQuery(disputesQuery(ws));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(ws));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(ws));
  const { data: audit } = useSuspenseQuery(auditQuery(ws));
  const names = new Map(p.merchants.map((v) => [v.m.id, v.m.name]));
  const months = pastMonths(p.today);
  const month = months.find((x) => x === search.month) ?? months[0]!;

  const files = new Map<string, EvidenceRow[]>();
  for (const e of evidence) if (e.dispute_id) files.set(e.dispute_id, [...(files.get(e.dispute_id) ?? []), e]);
  const winRates = winRateByReason(disputes.filter((d) => d.type === "dispute"));
  const records = qualityOf(audit);
  const pool = disputes
    .filter((d) => isFinished(d) && monthOf(d) === month)
    .map((d) => {
      const items = (files.get(d.id) ?? []).map((e) => ({ type: e.type, date: e.dated_on }));
      const check = checkEvidence(d.reason, items, d.payment_date);
      return { ref: d.ref, d, check, flags: flagsOf({ ref: d.ref, reason: d.reason, amount: d.amount, payment_date: d.payment_date, accepted: d.status === "accepted", evidence: items, winRate: winRates[d.reason].rate }, check) };
    });
  const sample: SampleCase[] = drawSample(pool, month, new Set(records.keys())).map((c) => ({ ...c, rec: records.get(c.ref), status: caseStatus(records.get(c.ref), c.calibrate), merchant: names.get(c.d.merchant_id) ?? "–" }));
  const results = search.view === "results";
  const selected = sample.find((c) => c.d.id === search.d) ?? sample[0];
  const open = (d: string) => navigate({ to: ".", search: (prev) => ({ ...prev, d }), replace: true, resetScroll: false });
  useRowKeys(results ? [] : sample.map((c) => c.d.id), selected?.d.id, open);
  const done = sample.filter((c) => c.status === "done").length;
  const untouched = sample.every((c) => c.status === "todo");

  return (
    <>
      <PageHeader
        title={t("quality.title")}
        lead={t("quality.lead")}
        actions={
          <Select value={month} onValueChange={(v) => navigate({ to: ".", search: (prev) => ({ view: prev.view, month: v }), replace: true })}>
            <SelectTrigger className="tap w-52 bg-card" aria-label={t("quality.month")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m} value={m}>
                  {f.month(`${m}-01`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div role="tablist" className="inline-flex border">
          {(["cases", "results"] as const).map((x) => (
            <button key={x} type="button" role="tab" aria-selected={results === (x === "results")} onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, view: x === "results" ? x : undefined }), replace: true })} className={cn("tap px-3 text-sm font-medium", results === (x === "results") ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
              {t(`quality.tab.${x}`)}
            </button>
          ))}
        </div>
        <p className="num text-sm text-muted-foreground">{t("quality.checkedOf", { done, total: sample.length })}</p>
      </div>
      {desk.mode === "demo" && untouched && sample.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border bg-card px-4 py-2 text-sm">
          <p>{t("quality.example")}</p>
          <Button
            type="button"
            variant="outline"
            className="tap"
            onClick={() => {
              loadQualityExamples({ qc, desk }, sample, locale);
              toast.success(t("quality.exampleLoaded"));
            }}
          >
            {t("quality.exampleButton")}
          </Button>
        </div>
      ) : null}
      {results ? (
        <QualityResults sample={sample} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[24rem_minmax(0,1fr)] 2xl:grid-cols-[28rem_minmax(0,1fr)]">
          <Panel title={t("quality.sample", { month: f.month(`${month}-01`) })} hint={t("quality.sampleHint", { n: sample.length, pool: pool.length })}>
            {sample.length === 0 ? <Empty>{t("quality.empty")}</Empty> : null}
            <ul className="divide-y lg:max-h-[calc(100dvh-19rem)] lg:min-h-80 lg:overflow-y-auto">
              {sample.map((c) => {
                const marks = settledMarks(c.rec, c.calibrate);
                const score = marks ? scoreOf(marks) : null;
                return (
                  <li key={c.ref}>
                    <button type="button" data-row={c.d.id} aria-current={c.ref === selected?.ref ? "true" : undefined} onClick={() => open(c.d.id)} className={cn("w-full space-y-1 px-4 py-2.5 text-left text-sm hover:bg-accent", c.ref === selected?.ref && "bg-accent")}>
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate">
                          <span className="num font-medium">{c.ref}</span> {c.merchant}
                        </span>
                        <span className="num shrink-0">{f.eur(c.d.amount)}</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">{c.random || !c.flags[0] ? t("quality.why.random") : t(`quality.why.${c.flags[0]}`)}</span>
                      <span className="flex flex-wrap gap-1.5">
                        {score ? <Tag level={score.passed ? "safe" : "act"}>{`${t(score.passed ? "quality.pass" : "quality.fail")} · ${score.total ?? "–"}`}</Tag> : <Tag level={c.status === "todo" ? "neutral" : "watch"}>{t(`quality.status.${c.status}`)}</Tag>}
                        {c.calibrate ? <Tag>{t("quality.calibration")}</Tag> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>
          {selected ? <QualityCaseFile key={`${selected.ref}-${selected.rec?.scores.length ?? 0}-${selected.rec?.agreed ? 1 : 0}`} c={selected} can={permissions(desk)} decisions={decisions} audit={audit} /> : null}
        </div>
      )}
    </>
  );
}
