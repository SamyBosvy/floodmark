import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { SCAM_STAGE_LEVEL, ScamFile, ScamForm, SignalCard, useLeft, useNow } from "@/components/desk/Scam";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, merchantYearQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { loadScamExamples } from "@/lib/desk/sandbox-actions";
import { scamCasesOf, scamOver, scamStage, setAsideOf, signalOpen } from "@/lib/desk/scam-log";
import { permissions, useDesk } from "@/lib/desk/session";
import { APPROVAL_PEAK_MIN, SCAM_RULES, SCAM_SOURCES, approvalSignal, isNewMerchant } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/scams")({
  validateSearch: z.object({ c: z.string().optional(), m: z.string().optional(), new: z.boolean().optional().catch(undefined) }),
  head: () => ({ meta: [{ title: `${en.scam.title} · ${en.app.name}` }, { name: "description", content: en.scam.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery]),
  component: ScamsPage,
});

const ORDER = { waiting: 0, block: 1, decision: 2, looking: 3, stopped: 4, cleared: 4 };

function ScamsPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const f = useFmt();
  const now = useNow();
  const left = useLeft();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const ws = desk.workspaceId;
  const { data: p } = useSuspenseQuery(portfolioQuery(ws));
  const { data: audit } = useSuspenseQuery(auditQuery(ws));
  const [loading, setLoading] = useState(false);
  const views = new Map(p.merchants.map((v) => [v.m.id, v]));
  const cases = scamCasesOf(audit).filter((c) => views.has(c.merchantId));
  const rows = cases.map((c) => ({ c, v: views.get(c.merchantId)!, stage: scamStage(c) })).sort((a, b) => ORDER[a.stage] - ORDER[b.stage] || (scamOver(a.stage) ? b.c.due.localeCompare(a.c.due) : a.c.due.localeCompare(b.c.due)));

  // Only merchants with enough failed payments can meet the approval trigger. Their days are then read one by one.
  const suspects = p.active.filter((v) => v.cardTesting.failed >= APPROVAL_PEAK_MIN);
  const years = useQueries({ queries: suspects.map((v) => merchantYearQuery(v.m.id, p.today)) });
  const aside = setAsideOf(audit);
  const signals = suspects.flatMap((v, i) => {
    const days = years[i]?.data;
    const s = days ? approvalSignal(days, p.today) : null;
    return s && signalOpen(v.m.id, s, cases, aside) ? [{ v, s }] : [];
  });
  const reading = years.some((x) => x.isPending);
  const unread = years.some((x) => x.isError);

  const early = p.active
    .filter((v) => isNewMerchant(v.m.onboarded_on, p.today) && v.metrics.online_count_30 > 0 && v.metrics.card_sales_30 > 0 && v.metrics.card_refunds_30 / v.metrics.card_sales_30 > SCAM_RULES.refundShare)
    .sort((a, b) => b.metrics.card_refunds_30 / b.metrics.card_sales_30 - a.metrics.card_refunds_30 / a.metrics.card_sales_30);
  const busy = new Set(rows.filter((x) => !scamOver(x.stage)).map((x) => x.v.m.id));
  const free = p.active.filter((v) => !busy.has(v.m.id)).sort((a, b) => a.m.name.localeCompare(b.m.name));
  const selected = search.new ? undefined : (rows.find((x) => x.c.id === search.c) ?? (search.m ? rows.find((x) => x.v.m.id === search.m && !scamOver(x.stage)) : rows[0]));
  const show = (s: { c?: string; m?: string; new?: boolean }) => navigate({ to: ".", search: s, replace: true, resetScroll: false });

  return (
    <>
      <PageHeader title={t("scam.title")} lead={t("scam.lead")} />
      {desk.mode === "demo" && cases.length === 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border bg-card px-4 py-2 text-sm">
          <p>{t("scam.example")}</p>
          <Button
            type="button"
            variant="outline"
            className="tap"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              const first = await loadScamExamples({ qc, desk }, locale).catch(() => null);
              setLoading(false);
              if (!first) return void toast.error(t("errors.generic"));
              toast.success(t("scam.exampleLoaded"));
              void show({ c: first });
            }}
          >
            {t("scam.exampleButton")}
          </Button>
        </div>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] 2xl:grid-cols-[24rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel
            title={t("scam.queue")}
            actions={
              can.propose && rows.length ? (
                <Button type="button" variant="outline" size="sm" className="tap" onClick={() => show({ new: true })}>
                  {t("scam.newAlert")}
                </Button>
              ) : undefined
            }
          >
            {rows.length === 0 ? <Empty>{t("scam.none")}</Empty> : null}
            <ul className="divide-y">
              {rows.map(({ c, v, stage }) => (
                <li key={c.id}>
                  <button type="button" aria-current={c.id === selected?.c.id ? "true" : undefined} onClick={() => show({ c: c.id })} className={cn("w-full space-y-1.5 px-4 py-2.5 text-left text-sm hover:bg-accent", c.id === selected?.c.id && "bg-accent")}>
                    <span className="block font-medium">{v.m.name}</span>
                    <span className="block text-xs text-muted-foreground">{t(`scam.trigger.${c.trigger}`)}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Tag level={SCAM_STAGE_LEVEL[stage]}>{t(`scam.stage.${stage}`)}</Tag>
                      {stage === "waiting" ? <span className="num text-xs">{left(c.due, now)}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={t("scam.signalsTitle")} hint={t("scam.signalsHint")}>
            {unread ? <Empty>{t("common.loadFailed")}</Empty> : reading ? <Empty>{t("common.loading")}</Empty> : signals.length === 0 ? <Empty>{t("scam.signalsNone")}</Empty> : null}
            <ul className="divide-y">
              {signals.map(({ v, s }) => (
                <SignalCard key={v.m.id} v={v} s={s} now={now} />
              ))}
            </ul>
          </Panel>
          <Panel title={t("scam.earlyTitle")} hint={t("scam.earlyHint", { share: f.pct(SCAM_RULES.refundShare), n: SCAM_RULES.refundPurchases })}>
            {early.length === 0 ? <Empty>{t("scam.earlyNone")}</Empty> : null}
            <ul className="divide-y text-sm">
              {early.slice(0, 6).map((v) => (
                <li key={v.m.id} className="flex items-baseline justify-between gap-3 px-4 py-2">
                  <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="min-w-0 underline-offset-4 hover:underline">
                    {v.m.name}
                  </Link>
                  <span className="num whitespace-nowrap text-xs text-muted-foreground">{t("scam.earlyRow", { share: f.pct(v.metrics.card_refunds_30 / v.metrics.card_sales_30, 1), n: f.num(v.metrics.online_count_30) })}</span>
                </li>
              ))}
            </ul>
            {early.length > 6 ? <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("scam.earlyMore", { n: early.length - 6 })}</p> : null}
          </Panel>
        </div>
        <div className="min-w-0">
          {selected ? (
            <>
              <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
                {selected.v.m.name}
                <Link to="/merchants/$merchantId" params={{ merchantId: selected.v.m.id }} className="text-sm font-normal text-muted-foreground underline underline-offset-4">
                  {t("exposure.action.openMerchant")}
                </Link>
              </h2>
              <ScamFile key={selected.c.id} onStay={() => show({ c: selected.c.id })} c={selected.c} v={selected.v} now={now} />
            </>
          ) : can.propose ? (
            <ScamForm key={search.m ?? "new"} merchants={free} preset={search.m} onOpened={(c) => show({ c })} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("scam.riskStarts")}</p>
          )}
        </div>
      </div>
      <Panel title={t("scam.rulesTitle")} className="mt-6">
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          {(["clock", "triggers", "exclude", "confirm", "refunds", "careful", "own"] as const).map((k) => (
            <li key={k}>{t(`scam.rule.${k}`, { floor: f.pct(SCAM_RULES.floor), drop: SCAM_RULES.drop * 100, tries: SCAM_RULES.minTries, share: f.pct(SCAM_RULES.refundShare), n: SCAM_RULES.refundPurchases })}</li>
          ))}
          <li>
            {t("desk.rules.checked", { date: f.date(SCAM_SOURCES.checkedOn) })}{" "}
            <a href={SCAM_SOURCES.mastercard} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              {t("scam.source.mastercard")}
            </a>
            ,{" "}
            <a href={SCAM_SOURCES.checkout} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              {t("scam.source.checkout")}
            </a>
            .
          </li>
        </ul>
      </Panel>
    </>
  );
}
