import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, LevelTag, PageHeader, PageLoading, Panel, Tag } from "@/components/desk/bits";
import { PlanFile, PlanForm, STATE_LEVEL } from "@/components/desk/Remediation";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, disputesQuery, merchantYearQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { merchantDisputes, plansOf, progressOf } from "@/lib/desk/remediation-log";
import { loadPlanExamples } from "@/lib/desk/sandbox-actions";
import { permissions, useDesk } from "@/lib/desk/session";
import { CLEAN_MONTHS, planState } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/plans")({
  validateSearch: z.object({ m: z.string().optional(), p: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.plan.title} · ${en.app.name}` }, { name: "description", content: en.plan.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery, disputesQuery]),
  component: PlansPage,
});

const RANK = { act: 2, watch: 1, safe: 0 };
const SOURCES = [
  { name: "J.P. Morgan, Mastercard Excessive Chargeback Program", url: "https://www.jpmorgan.com/directdoc/mastercard-excessive-chargeback-program-guide.pdf" },
  { name: "PayPal, release guide (Visa VAMP)", url: "https://developer.paypal.com/braintree/articles/risk-and-security/compliance/network-updates/2025/f-2025-all" },
];

function PlansPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const ws = desk.workspaceId;
  const { data: p } = useSuspenseQuery(portfolioQuery(ws));
  const { data: audit } = useSuspenseQuery(auditQuery(ws));
  const { data: disputes } = useSuspenseQuery(disputesQuery(ws));
  const [loading, setLoading] = useState(false);
  const views = new Map(p.merchants.map((v) => [v.m.id, v]));
  const plans = plansOf(audit).filter((x) => views.has(x.merchantId));
  const busy = new Set(plans.filter((x) => !x.ended).map((x) => x.merchantId));
  const over = p.active.filter((v) => v.monitor.northwind !== "safe" && !busy.has(v.m.id)).sort((a, b) => RANK[b.monitor.northwind] - RANK[a.monitor.northwind] || b.monitor.northwindEvents - a.monitor.northwindEvents);
  const plan = plans.find((x) => x.id === search.p) ?? (search.m ? plans.find((x) => x.merchantId === search.m && !x.ended) : undefined);
  const v = plan ? views.get(plan.merchantId) : (p.active.find((x) => x.m.id === search.m && !busy.has(x.m.id)) ?? (search.p || !plans.length ? over[0] : undefined));
  const shown = plan ?? (v ? undefined : plans[0]);
  const merchant = v ?? (shown ? views.get(shown.merchantId) : undefined);

  // The months of a plan are counted from each merchant's own days.
  const ids = [...new Set([...plans.map((x) => x.merchantId), ...(merchant ? [merchant.m.id] : [])])];
  const years = useQueries({ queries: ids.map((id) => merchantYearQuery(id, p.today)) });
  const days = new Map(ids.map((id, i) => [id, years[i]?.data]));
  const failed = years.some((x) => x.isError);
  const mine = merchant ? days.get(merchant.m.id) : undefined;

  return (
    <>
      <PageHeader title={t("plan.title")} lead={t("plan.lead")} />
      {desk.mode === "demo" && plans.length === 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border bg-card px-4 py-2 text-sm">
          <p>{t("plan.example")}</p>
          <Button
            type="button"
            variant="outline"
            className="tap"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              const first = await loadPlanExamples({ qc, desk }, locale).catch(() => null);
              setLoading(false);
              if (!first) return void toast.error(t("errors.generic"));
              toast.success(t("plan.exampleLoaded"));
              void navigate({ to: ".", search: { p: first }, replace: true });
            }}
          >
            {t("plan.exampleButton")}
          </Button>
        </div>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)] 2xl:grid-cols-[23rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel title={t("plan.list")}>
            {plans.length === 0 ? <Empty>{t("plan.none")}</Empty> : null}
            <ul className="divide-y">
              {plans.map((x) => {
                const d = days.get(x.merchantId);
                const s = d ? planState(progressOf(x, d, disputes, p.today, p.thresholds)).state : null;
                return (
                  <li key={x.id}>
                    <button type="button" aria-current={x.id === shown?.id ? "true" : undefined} onClick={() => navigate({ to: ".", search: { p: x.id }, replace: true, resetScroll: false })} className={cn("w-full space-y-1.5 px-4 py-2.5 text-left text-sm hover:bg-accent", x.id === shown?.id && "bg-accent")}>
                      <span className="block font-medium">{views.get(x.merchantId)?.m.name}</span>
                      {x.ended ? <Tag level={x.ended.outcome === "solved" ? "safe" : "neutral"}>{t(`plan.outcome.${x.ended.outcome}`)}</Tag> : s ? <Tag level={STATE_LEVEL[s]}>{t(`plan.state.${s}`)}</Tag> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>
          <Panel title={t("plan.overTitle")} hint={t("plan.overHint")}>
            {over.length === 0 ? <Empty>{t("plan.overNone")}</Empty> : null}
            <ul className="divide-y">
              {over.map((x) => (
                <li key={x.m.id}>
                  <button type="button" aria-current={!shown && x.m.id === merchant?.m.id ? "true" : undefined} onClick={() => navigate({ to: ".", search: { m: x.m.id }, replace: true, resetScroll: false })} className={cn("flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-accent", !shown && x.m.id === merchant?.m.id && "bg-accent")}>
                    <span className="min-w-0">
                      <span className="block font-medium">{x.m.name}</span>
                      <span className="num block text-xs text-muted-foreground">
                        Visa {f.pct(x.monitor.visaRatio, 1)} · Mastercard {f.pct(x.monitor.mcRatio, 1)}
                      </span>
                    </span>
                    <LevelTag level={x.monitor.northwind} />
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <div className="min-w-0">
          {!merchant ? (
            <p className="text-sm text-muted-foreground">{t("plan.overNone")}</p>
          ) : failed ? (
            <Empty>{t("common.loadFailed")}</Empty>
          ) : !mine ? (
            <PageLoading />
          ) : (
            <>
              <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
                {merchant.m.name}
                <Link to="/merchants/$merchantId" params={{ merchantId: merchant.m.id }} search={{ tab: "disputes" }} className="text-sm font-normal text-muted-foreground underline underline-offset-4">
                  {t("exposure.action.openMerchant")}
                </Link>
              </h2>
              {shown ? <PlanFile key={shown.id} onStay={() => navigate({ to: ".", search: { p: shown.id }, replace: true, resetScroll: false })} plan={shown} v={merchant} p={p} days={mine} disputes={merchantDisputes(disputes, merchant.m.id)} /> : can.disputes ? <PlanForm key={merchant.m.id} v={merchant} p={p} days={mine} disputes={merchantDisputes(disputes, merchant.m.id)} /> : <p className="text-sm text-muted-foreground">{t("plan.cannot")}</p>}
            </>
          )}
        </div>
      </div>
      <Panel title={t("plan.rulesTitle")} className="mt-6">
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          <li>{t("plan.rule.count")}</li>
          <li>{t("plan.rule.win")}</li>
          <li>{t("plan.rule.block")}</li>
          <li>{t("plan.rule.exit", { n: CLEAN_MONTHS })}</li>
          <li>{t("plan.rule.targets", { line: f.pct(p.thresholds.nwWatch, 2) })}</li>
          <li>{t("plan.rule.scheme")}</li>
          <li>
            {t("closure.sources")}{" "}
            {SOURCES.map((s, i) => (
              <span key={s.url}>
                {i ? ", " : ""}
                <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                  {s.name}
                </a>
              </span>
            ))}
            .
          </li>
        </ul>
      </Panel>
    </>
  );
}
