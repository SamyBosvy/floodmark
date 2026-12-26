import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Switch } from "@/components/ui/switch";
import { Empty, FormulaTip, LevelTag, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { EarlyRefund } from "@/components/desk/EarlyRefund";
import { SchemeMonitor } from "@/components/desk/SchemeMonitor";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { disputesQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import type { Level } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/monitor")({
  validateSearch: z.object({ all: z.boolean().optional().catch(undefined), view: z.string().optional(), m: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.monitor.title} · ${en.app.name}` }, { name: "description", content: en.monitor.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, disputesQuery, evidenceQuery]),
  component: MonitorPage,
});

const VIEWS = ["month", "schemes", "early"] as const;
const RANK: Record<Level, number> = { act: 2, watch: 1, safe: 0 };

function MonitorPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const view = VIEWS.find((x) => x === search.view) ?? "month";
  return (
    <>
      <PageHeader title={t("monitor.title")} lead={t(view === "early" ? "early.lead" : view === "schemes" ? "schemes.lead" : "monitor.lead")} />
      <div role="tablist" className="mb-4 inline-flex border">
        {VIEWS.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={view === x} onClick={() => navigate({ to: ".", search: x === "month" ? {} : { view: x }, replace: true })} className={cn("tap px-3 text-sm font-medium", view === x ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
            {t(x === "early" ? "early.tab" : x === "schemes" ? "schemes.tab" : "monitor.tab")}
          </button>
        ))}
      </div>
      {view === "early" ? <EarlyRefund p={p} merchant={search.m} onMerchant={(m) => navigate({ to: ".", search: { view: "early", m }, replace: true, resetScroll: false })} /> : view === "schemes" ? <SchemeMonitor p={p} /> : <MonthRatios />}
    </>
  );
}

function MonthRatios() {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const th = p.thresholds;
  const all = search.all === true;
  const rows = p.active
    .filter((v) => all || v.monitor.northwind !== "safe")
    .sort((a, b) => RANK[b.monitor.northwind] - RANK[a.monitor.northwind] || b.monitor.northwindEvents - a.monitor.northwindEvents || b.ratio12 - a.ratio12);
  const events = p.active.filter((v) => v.monitor.northwindEvents > 0).length;
  // Said once above the table instead of on every row.
  const minimumsFar = !p.active.some((v) => v.monitor.visaEvents >= th.visaMinEvents || v.metrics.mc_chargebacks_mtd >= th.mcMinChargebacks);
  const alerts = p.active.filter((v) => v.cardTesting.alert);
  const head = "px-3 py-2 font-medium";

  return (
    <>
      <p className="num mb-4 text-sm text-muted-foreground">{t("monitor.month", { month: f.month(p.month.start), elapsed: p.month.daysElapsed, total: p.month.daysInMonth })}</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t("monitor.portfolioTitle")} actions={<LevelTag level={p.visa.level} />}>
          <div className="space-y-3 px-4 py-4">
            <p className="num text-3xl font-medium">{f.pct(p.visa.ratio, 2)}</p>
            <p className="text-sm">{t("monitor.portfolioSentence", { events: f.num(p.visa.events), payments: f.num(p.visa.payments), ratio: f.pct(p.visa.ratio, 2) })}</p>
            {/* The two acquirer lines on one gauge. */}
            <div className="relative h-5 bg-muted" aria-hidden="true">
              <div className="absolute inset-y-0 left-0 bg-water" style={{ width: `${Math.min(100, (p.visa.ratio / (th.visaPortfolioLine2 * 1.5)) * 100)}%` }} />
              {[th.visaPortfolioLine1, th.visaPortfolioLine2].map((l) => (
                <div key={l} className="absolute -top-1 bottom-0 w-0.5 bg-foreground" style={{ left: `${(l / (th.visaPortfolioLine2 * 1.5)) * 100}%` }} />
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {t("monitor.portfolioLines", { line1: f.pct(th.visaPortfolioLine1, 1), line2: f.pct(th.visaPortfolioLine2, 1) })} {t(p.visa.level === "safe" ? "monitor.portfolioBelow" : p.visa.level === "watch" ? "monitor.portfolioBetween" : "monitor.portfolioAbove")} · {t("common.schemeRule")}
            </p>
            {p.visa.events < th.visaMinEvents ? <p className="text-sm">{t("monitor.portfolioMinimum", { min: f.num(th.visaMinEvents), events: f.num(p.visa.events) })}</p> : null}
          </div>
        </Panel>
        <Panel title={t("monitor.whyTitle")}>
          <p className="px-4 py-4 text-sm leading-relaxed">
            {t("monitor.why", { events: f.num(p.visa.events), minEvents: f.num(th.visaMinEvents), line1: f.pct(th.visaPortfolioLine1, 1), line2: f.pct(th.visaPortfolioLine2, 1), watch: f.pct(th.nwWatch, 2), act: f.pct(th.nwAct, 1), nwMin: th.nwMinEvents })}
          </p>
        </Panel>
      </div>

      <Panel className="mt-6" title={t("monitor.cardTestingTitle")} hint={t("monitor.cardTestingRule", { multiple: th.cardTestingMultiple })}>
        {alerts.length === 0 ? (
          <Empty>{t("monitor.cardTestingNone")}</Empty>
        ) : (
          <ul className="divide-y">
            {alerts.map((v) => (
              <li key={v.m.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-4 py-3 text-sm">
                <LevelTag level="act" />
                <span>
                  {t("monitor.cardTestingRow", { name: v.m.name, failed: f.num(v.cardTesting.failed), day: f.date(v.cardTesting.day), avg: f.num(v.cardTesting.avg, 1), multiple: f.num(v.cardTesting.multiple) })}{" "}
                  <Link to="/drill" search={{ merchant: v.m.id, scenario: "card_testing" }} className="font-medium text-primary underline underline-offset-4">
                    {t("exposure.action.drill")}
                  </Link>{" "}
                  ·{" "}
                  <Link to="/attack" search={{ m: v.m.id }} className="font-medium text-primary underline underline-offset-4">
                    {t("attack.replay")}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        className="mt-6"
        title={t("common.merchants")}
        actions={
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <Switch checked={!all} onCheckedChange={(c) => navigate({ to: ".", search: { all: c ? undefined : true }, replace: true })} />
            {t("monitor.onlyFlagged")}
          </label>
        }
      >
        <p className="border-b px-4 py-3 text-sm">
          {t("monitor.summary", { flagged: p.active.filter((v) => v.monitor.northwind !== "safe").length, events })}{" "}
          {minimumsFar ? t("monitor.minimumsFar", { visa: f.num(th.visaMinEvents), mc: f.num(th.mcMinChargebacks) }) : null}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className={head}>{t("monitor.col.merchant")}</th>
                <th className={`${head} text-right`}>
                  <span className="inline-flex items-center gap-1">
                    {t("monitor.col.visaRatio")}
                    <FormulaTip formulaKey="formula.visaRatio" label={t("monitor.col.visaRatio")} />
                  </span>
                </th>
                <th className={`${head} hidden text-right @lg:table-cell`}>
                  <span className="inline-flex items-center gap-1">
                    {t("monitor.col.mcRatio")}
                    <FormulaTip formulaKey="formula.mcRatio" label={t("monitor.col.mcRatio")} />
                  </span>
                </th>
                <th className={`${head} hidden text-right @2xl:table-cell`}>
                  <span className="inline-flex items-center gap-1">
                    {t("monitor.col.projected")}
                    <FormulaTip formulaKey="formula.monthEnd" label={t("monitor.col.projected")} />
                  </span>
                </th>
                <th className={`${head} hidden text-right @4xl:table-cell`}>{t("monitor.col.ratio12")}</th>
                <th className={`${head} hidden text-right @4xl:table-cell`}>
                  <span className="inline-flex items-center gap-1">
                    {t("monitor.col.fraudBps")}
                    <FormulaTip formulaKey="formula.fraudBps" label={t("monitor.col.fraudBps")} />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((v) => {
                const m = v.monitor;
                const cell = "num px-3 py-2.5 text-right";
                const small = "block text-xs font-normal text-muted-foreground";
                const over = <Tag level="act">{t("monitor.over")}</Tag>;
                return (
                  <tr key={v.m.id} className="align-top">
                    <td className="px-3 py-2.5">
                      <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} search={{ tab: "disputes" }} className="mr-2 font-medium underline-offset-4 hover:underline">
                        {v.m.name}
                      </Link>
                      <LevelTag level={m.northwind} />
                      {m.northwind !== "safe" ? (
                        <Link to="/plans" search={{ m: v.m.id }} className="mt-0.5 block w-fit text-xs underline underline-offset-4">
                          {t("plan.one")}
                        </Link>
                      ) : null}
                      {m.northwindEvents > 0 && m.visaEvents < th.nwMinEvents && v.metrics.mc_chargebacks_mtd < th.nwMinEvents ? <span className="mt-0.5 block text-xs text-muted-foreground">{t("monitor.tooFew")}</span> : null}
                    </td>
                    <td className={cell}>
                      <span className="font-medium">{f.pct(m.visaRatio, 2)}</span>
                      <span className={small}>{t("monitor.ofPayments", { n: f.num(m.visaEvents), total: f.num(v.metrics.visa_online_mtd) })}</span>
                      {m.visaOverLimit ? over : null}
                    </td>
                    <td className={`${cell} hidden @lg:table-cell`}>
                      <span className="font-medium">{f.pct(m.mcRatio, 2)}</span>
                      <span className={small}>{t("monitor.ofPayments", { n: f.num(v.metrics.mc_chargebacks_mtd), total: f.num(v.metrics.mc_payments_last_month) })}</span>
                      {m.mcOverLimit ? over : null}
                    </td>
                    <td className={`${cell} hidden @2xl:table-cell`}>
                      <span className="block">Visa {m.visaProjectedEvents === null ? "–" : f.num(m.visaProjectedEvents)}</span>
                      <span className="block">Mastercard {m.mcProjectedChargebacks === null ? "–" : f.num(m.mcProjectedChargebacks)}</span>
                    </td>
                    <td className={`${cell} hidden @4xl:table-cell`}>{f.pct(v.ratio12, 2)}</td>
                    <td className={`${cell} hidden @4xl:table-cell`}>{f.num(v.fraudBps, 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? <Empty>{t("common.noRows")}</Empty> : null}
      </Panel>
    </>
  );
}
