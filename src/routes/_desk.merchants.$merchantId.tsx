import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BandBadge, BandTag, Empty, ExposureBar, FormulaTip, PageLoading, Panel, SisterLink, Tag, useTerm, Missing } from "@/components/desk/bits";
import { useTriggerText } from "@/components/desk/ReviewText";
import { NotesTab } from "@/components/desk/Tasks";
import { AuditTimeline } from "@/components/desk/AuditTimeline";
import { BlockList, DecisionStatusTag, DraftCard, useProposalText } from "@/components/desk/parts";
import { TrendChart } from "@/components/desk/TrendChart";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type TKey } from "@/i18n";
import { draftNotice, useDeskFn } from "@/lib/desk/actions";
import { en } from "@/i18n/en";
import type { MerchantView, Portfolio } from "@/lib/desk/portfolio";
import { auditQuery, dailyQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import { useReviews } from "@/lib/desk/reviews";
import { useTasks } from "@/lib/desk/tasks";
import { healthBand, kycCases, vitalsAccounts } from "@/lib/sister-apps";
import { useMerchantTrend } from "@/lib/desk/trends";
import { addDays, diffDays } from "@/lib/format";
import { BANDS, BAND_RANGES, SCHEME_CODES, buildCheckpoints, levelCondition, releaseSchedule, smallestChangeToLowerBand, sortedFactors, trendRatio, type Band, type Block, type Explained } from "@/lib/risk";
import { cn } from "@/lib/utils";

const TABS = ["exposure", "disputes", "score", "reserve", "decisions", "notes", "log"] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_desk/merchants/$merchantId")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.common.merchant} · ${en.app.name}` }, { name: "description", content: en.app.description }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, disputesQuery, evidenceQuery]),
  component: MerchantPage,
});

type Source = "futureDelivery" | "expectedChargebacks" | "refund" | "negativeBalance" | "reserve";

function MerchantPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const { merchantId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const tasks = useTasks(desk.workspaceId);
  const v = p.merchants.find((x) => x.m.id === merchantId);
  if (!v) {
    return (
      <Missing back={<Link to="/merchants">{t("nav.merchants")}</Link>}>{t("common.notFoundBody")}</Missing>
    );
  }
  const tab: Tab = TABS.includes(search.tab as Tab) ? (search.tab as Tab) : "exposure";
  const openTasks = tasks?.filter((x) => x.merchantId === v.m.id && !x.done).length ?? 0;
  const highRiskGoodCustomer = v.m.health_score >= p.thresholds.healthHigh && (v.band === "D" || v.band === "E");

  return (
    <>
      <header className="mb-5">
        <Link to="/merchants" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {t("nav.merchants")}
        </Link>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{v.m.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {td(`country.${v.m.country}`)} · {t("merchant.customerSince", { date: f.date(v.m.onboarded_on) })} · <span className="num">{t("merchant.mcc", { mcc: v.m.mcc })}</span>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="outline" className="tap">
              <Link to="/drill" search={{ merchant: v.m.id }}>
                {t("merchant.runDrill")}
              </Link>
            </Button>
            {v.m.status === "active" ? (
              <Button asChild variant="outline" className="tap">
                <Link to="/credit" search={{ m: v.m.id }}>
                  {t("credit.one")}
                </Link>
              </Button>
            ) : null}
            {can.propose && v.m.status === "active" ? (
              <Button asChild className="tap">
                <Link to="/propose" search={{ merchant: v.m.id }}>
                  {t("merchant.proposeReserve")}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="mt-4 border bg-card">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 border-b p-4 sm:gap-5">
            <BandBadge band={v.band} />
            <div className="min-w-0">
              <p className="text-lg font-semibold leading-snug sm:text-xl">
                {v.exposure.ead <= 0 ? t("merchant.noExposure") : v.exposure.uncovered <= 0 ? t("merchant.summaryCovered", { exposure: f.eur(v.exposure.ead) }) : t("merchant.summary", { uncovered: f.eur(v.exposure.uncovered), exposure: f.eur(v.exposure.ead) })}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {v.score ? `${t("score.total", { total: v.score.total })}. ` : ""}
                {v.exposure.uncovered > 0 && v.exposure.targetReserve > v.exposure.reserveHeld ? t("merchant.summaryTarget", { held: f.eur(v.exposure.reserveHeld), target: f.eur(v.exposure.targetReserve) }) : t("merchant.summaryHeld", { held: f.eur(v.exposure.reserveHeld) })}
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-2 text-sm sm:grid-cols-4 sm:divide-x">
            <Fact label={t("merchants.col.sector")}>{td(`sector.${v.m.sector}`)}</Fact>
            <Fact label={t("legalForm.label")}>
              {td(`legalForm.${v.m.legal_form}`)}
              {v.m.status !== "active" ? <Tag className="ml-2">{td(`merchantStatus.${v.m.status}`)}</Tag> : null}
            </Fact>
            <Fact label={t("kyc.label")}>
              {td(`kyc.${v.m.kyc_tier}`)} <SisterLink href={kycCases(v.m.kyc_tier)} label={t("sister.kyc", { tier: td(`kyc.${v.m.kyc_tier}`) })}>{t("kyc.from")}</SisterLink>
            </Fact>
            <Fact label={t("health.label")}>
              <span className="num">{v.m.health_score}</span>
              <span className="text-muted-foreground"> / 100</span> <SisterLink href={vitalsAccounts(v.m.health_score)} label={t("sister.vitals", { band: t(`sister.band.${healthBand(v.m.health_score)}`) })}>{t("health.from")}</SisterLink>
            </Fact>
          </dl>
        </div>
        <NextReview v={v} p={p} />
        {highRiskGoodCustomer ? (
          <p role="note" className="mt-3 border border-watch bg-watch-soft px-4 py-2 text-sm font-medium">
            {t("merchant.goodCustomerHighRisk")}
          </p>
        ) : null}
        {v.m.status !== "active" ? (
          <p role="note" className="mt-3 border bg-muted px-4 py-2 text-sm">
            {v.m.status === "failed" && v.m.failed_on ? `${t("merchant.failedOn", { date: f.date(v.m.failed_on) })}. ` : ""}
            {t("merchant.closedNote")}
          </p>
        ) : null}
      </header>

      <Tabs value={tab} onValueChange={(x) => navigate({ to: ".", search: { tab: x === "exposure" ? undefined : x }, replace: true })}>
        <div className="overflow-x-auto">
          <TabsList className="h-auto rounded-none bg-transparent p-0">
            {TABS.map((x) => (
              <TabsTrigger key={x} value={x} className="tap rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                {t(`merchant.tabs.${x}`)}
                {x === "notes" && openTasks > 0 ? <span className="num ml-1.5 bg-muted px-1.5 text-xs">{openTasks}</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="exposure" className="mt-4">
          <ExposureTab v={v} p={p} />
        </TabsContent>
        <TabsContent value="disputes" className="mt-4">
          <DisputesTab v={v} />
        </TabsContent>
        <TabsContent value="score" className="mt-4">
          <ScoreTab v={v} p={p} />
        </TabsContent>
        <TabsContent value="reserve" className="mt-4">
          <ReserveTab v={v} p={p} />
        </TabsContent>
        <TabsContent value="decisions" className="mt-4">
          <DecisionsTab v={v} />
        </TabsContent>
        <TabsContent value="notes" className="mt-4">
          <NotesTab merchant={{ id: v.m.id, name: v.m.name }} today={p.today} />
        </TabsContent>
        <TabsContent value="log" className="mt-4">
          <LogTab v={v} />
        </TabsContent>
      </Tabs>
    </>
  );
}

/** When this merchant is next looked at, with the way to do it. */
function NextReview({ v, p }: { v: MerchantView; p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const text = useTriggerText();
  const r = useReviews(p)?.find((x) => x.v.m.id === v.m.id);
  if (!r) return null;
  const why = r.triggers.length ? r.triggers.map(text).join(" ") : r.state === "overdue" ? t("reviews.overdue", { when: f.rel(r.due, p.today) }) : t("reviews.every", { days: f.days(r.every) });
  return (
    <p className={cn("mt-3 border px-4 py-2 text-sm", r.state === "planned" ? "bg-card" : "border-act bg-act-soft")}>
      <span className="font-medium">{r.state === "planned" ? `${t("reviews.next")}${f.colon}${f.date(r.due)}` : t("reviews.needed")}</span> · {why}{" "}
      <Link to="/reviews" search={{ m: v.m.id }} className="font-medium underline underline-offset-4">
        {t("reviews.open")}
      </Link>
    </p>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function ExposureTab({ v, p }: { v: MerchantView; p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const term = useTerm();
  const [source, setSource] = useState<Source | null>(null);
  const e = v.exposure;
  const rows: Array<{ id: Source | "ead" | "uncovered" | "lgd" | "expectedLoss" | "targetReserve"; label: TKey; value: string; explained?: Explained; clickable: boolean; strong?: boolean; note?: string; vars?: Record<string, string> }> = [
    { id: "futureDelivery", label: "term.futureDelivery", value: f.eur(e.futureDelivery), explained: e.explain.futureDelivery, clickable: true },
    { id: "expectedChargebacks", label: "term.expectedChargebacks", value: f.eur(e.expectedChargebacks), explained: e.explain.expectedChargebacks, clickable: true },
    { id: "refund", label: "term.refund", value: f.eur(e.refund), explained: e.explain.refund, clickable: true },
    { id: "negativeBalance", label: "term.negativeBalance", value: f.eur(e.negativeBalance), clickable: true },
    { id: "ead", label: "term.ead", value: f.eur(e.ead), explained: e.explain.ead, clickable: false, strong: true },
    { id: "reserve", label: "term.reserve", value: f.eur(e.reserveHeld), clickable: true },
    { id: "uncovered", label: "term.uncovered", value: f.eur(e.uncovered), explained: e.explain.uncovered, clickable: false, strong: true },
    { id: "lgd", label: "term.lgd", value: f.pct(e.lgd), explained: e.explain.lgd, clickable: false, vars: { floor: f.pct(p.thresholds.lgdFloor) } },
    { id: "expectedLoss", label: "term.expectedLoss", value: f.eur(e.expectedLoss), explained: e.explain.expectedLoss, clickable: false, note: `${t("term.pd")} ${f.pct(e.pd, 1)} · ${t("common.pdNote")}` },
    { id: "targetReserve", label: "term.targetReserve", value: f.eur(e.targetReserve), explained: e.explain.targetReserve, clickable: false, note: `${t("term.coverage")} ${f.pct(e.coverage)} · ${t("common.assumption")}` },
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel title={t("merchant.tabs.exposure")} hint={t("merchant.clickHint")}>
        <ul className="divide-y">
          {rows.map((r) => {
            const body = (
              <>
                <span className="min-w-0">
                  <span className={cn("block text-sm", r.strong && "font-semibold")}>{t(r.label)}</span>
                  {r.explained ? <span className="num block truncate text-xs text-muted-foreground">{r.explained.terms.map((x) => term(x)).join(r.explained.op === "x" ? " × " : r.explained.op === "+" ? " + " : r.explained.op === "/" ? " ÷ " : " − ")}</span> : null}
                  {r.note ? <span className="block text-xs text-muted-foreground">{r.note}</span> : null}
                </span>
                <span className={cn("num shrink-0 text-right text-sm", r.strong && "text-base font-medium")}>{r.value}</span>
              </>
            );
            return (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 pr-2">
                {r.clickable ? (
                  <button type="button" onClick={() => setSource(r.id as Source)} className="tap grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-left hover:bg-accent" aria-haspopup="dialog">
                    {body}
                  </button>
                ) : (
                  <div className="tap grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2">{body}</div>
                )}
                {r.explained ? <FormulaTip explained={r.explained} label={t(r.label)} {...(r.vars ? { vars: r.vars } : {})} /> : <span className="size-6" />}
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel className="self-start" title={t("term.uncovered")}>
        <div className="space-y-3 px-4 py-4">
          <p className="num text-3xl font-medium">{f.eur(e.uncovered)}</p>
          <ExposureBar exposure={e.ead} reserve={e.reserveHeld} max={Math.max(e.ead, e.reserveHeld, 1)} />
          <p className="text-sm">{e.ead <= 0 ? t("merchant.noExposure") : e.uncovered <= 0 ? t("merchant.fullyCovered") : t("merchant.coverLine", { uncovered: f.eur(e.uncovered), share: f.pct(e.coveredShare) })}</p>
          <p className="text-xs text-muted-foreground">{t("exposure.topHint")}</p>
        </div>
      </Panel>
      <Sheet open={source !== null} onOpenChange={(o) => !o && setSource(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          {source ? <SourceRows v={v} p={p} source={source} /> : null}
        </SheetContent>
      </Sheet>
      <MerchantTrends v={v} p={p} />
    </div>
  );
}

function MerchantTrends({ v, p }: { v: MerchantView; p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const { points, failed } = useMerchantTrend(v, p);
  if (failed) return null;
  return (
    <Panel className="lg:col-span-2" title={t("trend.title")} hint={t("trend.hint")}>
      {points ? (
        <div className="grid divide-y @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
          <TrendChart title={t("term.ead")} points={points.map((x) => ({ date: x.date, value: x.exposure }))} format={f.eur} />
          <TrendChart title={t("trend.sales")} points={points.map((x) => ({ date: x.date, value: x.sales }))} format={f.eur} />
          <TrendChart title={t("trend.ratio")} points={points.map((x) => ({ date: x.date, value: trendRatio(x) }))} format={(x) => f.pct(x, 2)} />
        </div>
      ) : (
        <div className="h-44 animate-pulse bg-muted" role="status" aria-label={t("common.loading")} />
      )}
    </Panel>
  );
}

function SourceRows({ v, p, source }: { v: MerchantView; p: Portfolio; source: Source }) {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const daily = useQuery({ ...dailyQuery(v.m.id), enabled: source === "futureDelivery" || source === "refund" });
  const disputes = useQuery({ ...disputesQuery(desk.workspaceId), enabled: source === "expectedChargebacks" });
  const labels: Record<Source, TKey> = { futureDelivery: "term.futureDelivery", expectedChargebacks: "term.expectedChargebacks", refund: "term.refund", negativeBalance: "term.negativeBalance", reserve: "term.reserve" };
  const sub: Record<Source, TKey> = { futureDelivery: "merchant.sourceDaily", expectedChargebacks: "merchant.sourceDisputes", refund: "merchant.sourceRefunds", negativeBalance: "merchant.sourceNegative", reserve: "merchant.sourceReserve" };
  const from30 = addDays(p.today, -30);
  const from90 = addDays(p.today, -90);
  const th = "px-2 py-2 font-medium";
  const td2 = "num px-2 py-1.5";
  let body: React.ReactNode = null;
  if (source === "futureDelivery" || source === "refund") {
    if (daily.isPending) body = <PageLoading />;
    else if (daily.isError) body = <Empty>{t("common.loadFailed")}</Empty>;
    else {
      const rows = daily.data.filter((r) => r.day >= from30 && (source === "futureDelivery" ? r.channel === "online" : r.refunds_eur > 0));
      body = rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className={th}>{t("merchant.col.day")}</th>
                <th className={th}>{t("merchant.col.channel")}</th>
                <th className={cn(th, "text-right")}>{t("merchant.col.sales")}</th>
                {source === "futureDelivery" ? (
                  <>
                    <th className={cn(th, "text-right")}>{t("merchant.col.shareLater")}</th>
                    <th className={cn(th, "text-right")}>{t("merchant.col.days")}</th>
                  </>
                ) : (
                  <th className={cn(th, "text-right")}>{t("merchant.col.refunds")}</th>
                )}
                <th className={cn(th, "text-right")}>{t("merchant.col.loaded")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td2}>{f.date(r.day)}</td>
                  <td className="px-2 py-1.5">{td(`channel.${r.channel}`)}</td>
                  <td className={cn(td2, "text-right")}>{f.eur(r.sales_eur)}</td>
                  {source === "futureDelivery" ? (
                    <>
                      <td className={cn(td2, "text-right")}>{f.pct(r.share_delivered_later)}</td>
                      <td className={cn(td2, "text-right")}>{f.num(r.avg_days_to_delivery)}</td>
                    </>
                  ) : (
                    <td className={cn(td2, "text-right")}>{f.eur(r.refunds_eur, 2)}</td>
                  )}
                  <td className={cn(td2, "text-right text-muted-foreground")}>{f.dateTime(r.loaded_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{t("common.noRows")}</Empty>
      );
    }
  } else if (source === "expectedChargebacks") {
    if (disputes.isPending) body = <PageLoading />;
    else if (disputes.isError) body = <Empty>{t("common.loadFailed")}</Empty>;
    else {
      const rows = disputes.data.filter((d) => d.merchant_id === v.m.id && d.opened_on >= from90).sort((a, b) => b.opened_on.localeCompare(a.opened_on));
      body = (
        <>
          <p className="mb-3 text-sm">
            {t("merchant.winRate")}{f.colon}<span className="num">{f.pct(v.winRate)}</span> <span className="text-muted-foreground">({t(v.winRateOwn ? "merchant.winRateOwn" : "merchant.winRatePortfolio")})</span>
          </p>
          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className={th}>{t("desk.col.ref")}</th>
                    <th className={th}>{t("common.date")}</th>
                    <th className={th}>{t("desk.col.reason")}</th>
                    <th className={th}>{t("common.type")}</th>
                    <th className={cn(th, "text-right")}>{t("common.amount")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((d) => (
                    <tr key={d.id}>
                      <td className={td2}>{d.ref}</td>
                      <td className={td2}>{f.date(d.opened_on)}</td>
                      <td className="px-2 py-1.5">{td(`disputeReason.${d.reason}`)}</td>
                      <td className="px-2 py-1.5">
                        {td(`network.${d.network}`)} · {td(`disputeType.${d.type}`)}
                      </td>
                      <td className={cn(td2, "text-right")}>{f.eur(d.amount, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>{t("common.noRows")}</Empty>
          )}
        </>
      );
    }
  } else if (source === "negativeBalance") {
    body = (
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt>{t("term.negativeBalance")}</dt>
          <dd className="num">{f.eur(v.m.negative_balance, 2)}</dd>
        </div>
        <p className="text-muted-foreground">{t("merchant.negativeDays", { n: v.m.negative_days_90 })}</p>
      </dl>
    );
  } else {
    body = v.reserve ? <ReserveFacts v={v} /> : <Empty>{t("merchant.reserveNone")}</Empty>;
  }
  return (
    <>
      <SheetHeader>
        <SheetTitle>{t("merchant.sourceTitle", { component: t(labels[source]) })}</SheetTitle>
        <SheetDescription>{t(sub[source])}</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-6">{body}</div>
    </>
  );
}

function ReserveFacts({ v }: { v: MerchantView }) {
  const { t } = useI18n();
  const f = useFmt();
  const r = v.reserve;
  if (!r) return null;
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between gap-4">
        <dt>{t(`merchant.reserveType.${r.type}`)}</dt>
        <dd className="num font-medium">{f.eur(r.balance)}</dd>
      </div>
      {r.type === "rolling" ? <p className="text-muted-foreground">{t("merchant.reserveTerms", { pct: f.share(r.percentage), days: r.days_held })}</p> : null}
      {r.payout_delay_days > 0 ? <p>{t("merchant.payoutDelay", { days: r.payout_delay_days })}</p> : null}
      {r.monthly_sales_limit ? <p>{t("merchant.salesLimit", { amount: f.eur(r.monthly_sales_limit) })}</p> : null}
    </dl>
  );
}

/** Decisions that set the terms now on record. */
const RESERVE_KINDS = new Set(["reserve", "limit", "payout_delay", "close_account"]);

function ReserveTab({ v, p }: { v: MerchantView; p: Portfolio }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const text = useProposalText();
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const e = v.exposure;
  const r = v.reserve;
  const gap = Math.max(0, e.targetReserve - e.reserveHeld);
  const history = decisions.filter((d) => d.merchant_id === v.m.id && d.status === "Approved" && RESERVE_KINDS.has(d.kind)).sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? ""));
  const release = r ? releaseSchedule({ type: r.type, balance: r.balance, daysHeld: r.days_held, payoutDelayDays: r.payout_delay_days, dailyPayout: v.drill.avgDailyPayout }) : [];
  const buildDays = r?.full_on ? diffDays(r.full_on, p.today) : 0;
  const target = r?.target_balance ?? 0;
  const steps = r && buildDays > 0 ? buildCheckpoints(buildDays).map((day) => ({ day, left: r.balance + (target - r.balance) * (day / buildDays) })) : [];
  const table = (rows: Array<{ day: number; left: number }>) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">{t("common.date")}</th>
            <th className="px-4 py-2 text-right font-medium">{t("term.reserve")}</th>
            <th className="px-4 py-2 text-right font-medium">{t("term.uncovered")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((x) => (
            <tr key={x.day}>
              <td className="px-4 py-2">{x.day === 0 ? t("common.today") : f.date(addDays(p.today, x.day))}</td>
              <td className="num px-4 py-2 text-right">{f.eur(x.left)}</td>
              <td className="num px-4 py-2 text-right">{f.eur(Math.max(0, e.ead - x.left))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel title={t("merchant.reserveNow")}>
        <div className="space-y-4 px-4 py-4">
          {r ? <ReserveFacts v={v} /> : <p className="text-sm">{t("merchant.reserveNone")}</p>}
          <div className="pb-2">
            <ExposureBar exposure={e.ead} reserve={e.reserveHeld} max={Math.max(e.ead, e.reserveHeld, e.targetReserve, 1)} target={e.targetReserve} />
          </div>
          <p className="text-sm font-medium">{gap > 0 ? t("merchant.gapToTarget", { band: v.band, target: f.eur(e.targetReserve), gap: f.eur(gap) }) : t("merchant.atTarget", { band: v.band, target: f.eur(e.targetReserve) })}</p>
          <p className="text-xs text-muted-foreground">
            {t("merchant.targetLine")} {t("formula.targetReserve")} · {t("common.assumption")}
          </p>
        </div>
      </Panel>
      <Panel title={t("merchant.historyTitle")}>
        {history.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted-foreground">{t(r ? "merchant.historyNone" : "merchant.historyNoReserve")}</p>
        ) : (
          <ol className="divide-y">
            {history.map((d) => (
              <li key={d.id} className="px-4 py-3 text-sm">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <Link to="/decisions" search={{ id: d.id, tab: "all" }} className="font-medium underline underline-offset-4">
                    {text(d.proposal)}
                  </Link>
                  <span className="num text-xs text-muted-foreground">{f.date(d.decided_at)}</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("merchant.historyBy", { ref: d.ref, maker: d.maker_name, checker: d.checker_name ?? "–" })}</p>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      {steps.length > 0 ? (
        <Panel title={t("calc.buildTitle")} hint={t("merchant.reserveBuilding", { target: f.eur(target), date: f.date(r?.full_on) })}>
          {table(steps)}
        </Panel>
      ) : null}
      {r && r.balance > 0 ? (
        <Panel title={t("merchant.releaseTitle")} {...(release.length > 0 ? { hint: t("merchant.releaseHint") } : {})}>
          {release.length > 0 ? table(release) : <p className="px-4 py-4 text-sm">{t("merchant.releaseFixed")}</p>}
          {release.length > 0 ? <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("merchant.releaseNote")}</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}

function DisputesTab({ v }: { v: MerchantView }) {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const { data } = useSuspenseQuery(disputesQuery(desk.workspaceId));
  const rows = data.filter((d) => d.merchant_id === v.m.id).sort((a, b) => b.opened_on.localeCompare(a.opened_on));
  return (
    <Panel
      title={t("merchant.tabs.disputes")}
      hint={`${t("merchant.ratio12")}${f.colon}${f.pct(v.ratio12, 2)} · ${t("merchant.winRate")}${f.colon}${f.pct(v.winRate)} (${t(v.winRateOwn ? "merchant.winRateOwn" : "merchant.winRatePortfolio")})`}
    >
      {rows.length === 0 ? (
        <Empty>{t("merchant.disputesNone")}</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{t("desk.col.ref")}</th>
                <th className="px-3 py-2 font-medium">{t("common.date")}</th>
                <th className="px-3 py-2 font-medium">{t("desk.col.reason")}</th>
                <th className="px-3 py-2 font-medium">{t("common.type")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("common.amount")}</th>
                <th className="px-3 py-2 font-medium">{t("common.status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="num px-3 py-2">
                    {d.type === "dispute" ? (
                      <Link to="/disputes" search={{ d: d.id, show: "all" }} className="underline underline-offset-4">
                        {d.ref}
                      </Link>
                    ) : (
                      d.ref
                    )}
                  </td>
                  <td className="num px-3 py-2">{f.date(d.opened_on)}</td>
                  <td className="px-3 py-2">
                    {td(`disputeReason.${d.reason}`)} {d.type === "dispute" ? <span className="num text-xs text-muted-foreground">{SCHEME_CODES[d.network][d.reason]}</span> : null}
                  </td>
                  <td className="px-3 py-2">
                    {td(`network.${d.network}`)} · {td(`disputeType.${d.type}`)}
                  </td>
                  <td className="num px-3 py-2 text-right">{f.eur(d.amount, 2)}</td>
                  <td className="px-3 py-2">
                    <Tag level={d.outcome === "won" ? "safe" : d.outcome === "lost" ? "act" : "neutral"}>{d.outcome ? td(`outcome.${d.outcome}`) : td(`disputeStatus.${d.status}`)}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function ScoreTab({ v, p }: { v: MerchantView; p: Portfolio }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td, locale } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const save = useDeskFn("saveDecision");
  const submit = useDeskFn("submitDecision");
  const draft = useDeskFn("generateDraft");
  const { data: drafts } = useSuspenseQuery(draftsQuery(desk.workspaceId));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(desk.workspaceId));
  const [band, setBand] = useState<Band>(v.band);
  const [reason, setReason] = useState("");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [busy, setBusy] = useState(false);
  const s = v.score;
  if (!s) return <Empty>{t("common.noRows")}</Empty>;
  const move = smallestChangeToLowerBand(s.points);
  const refs = new Set(evidence.filter((e) => e.merchant_id === v.m.id).map((e) => e.ref));
  const explanation = drafts.find((d) => d.merchant_id === v.m.id && d.kind === "score_explanation" && d.status !== "rejected");
  const unitValue = (unit: "months" | "pct" | "ratio" | "days", value: number) => td(`score.unit.${unit}`, { v: unit === "pct" ? f.pct(value, 2) : f.num(value, unit === "ratio" ? 2 : 0) });

  const propose = async () => {
    setBusy(true);
    setBlocks([]);
    const saved = await act(() => save({ data: { merchantId: v.m.id, kind: "score_override", proposal: { band, fromBand: v.band }, evidenceIds: [], reason } }));
    if (saved) {
      const done = await act(() => submit({ data: { id: saved.id } }), { success: t("decisions.submittedOk"), onBlocked: setBlocks });
      if (done) setReason("");
    }
    setBusy(false);
  };
  const explain = async () => {
    setBusy(true);
    await act(() => draft({ data: { kind: "score_explanation", merchantId: v.m.id, locale } }), { success: (d) => t(draftNotice(d.source)) });
    setBusy(false);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title={t("score.pointsList")} hint={`${t("score.scoredOn", { date: f.date(s.scored_on) })} · ${t("score.total", { total: s.total })}`} actions={<BandTag band={v.band} />}>
        {s.override_band ? <p className="border-b bg-watch-soft px-4 py-2 text-sm">{t("score.overridden", { from: s.band, reason: s.override_reason ?? "" })}</p> : null}
        <ol className="divide-y">
          {sortedFactors(s.points).map((x) => (
            <li key={x.factor} className="grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-center gap-3 px-4 py-2">
              <span className="min-w-0">
                <span className="block text-sm">{t(`score.factorName.${x.factor}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`score.factorHelp.${x.factor}`)}</span>
              </span>
              <span className="h-2 bg-muted" aria-hidden="true">
                <span className="block h-2 bg-water" style={{ width: `${(x.points / 20) * 100}%` }} />
              </span>
              <span className="num text-right text-sm font-medium">{x.points}</span>
            </li>
          ))}
        </ol>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {t("term.pd")} {f.pct(p.thresholds.pd[v.band], 1)} · {t("common.pdNote")}
        </p>
      </Panel>
      <div className="space-y-6">
        <Panel title={t("score.moveDown")}>
          <div className="space-y-2 px-4 py-3 text-sm">
            {move ? (
              <>
                <p>{t("score.moveDownText", { points: move.pointsNeeded, band: move.toBand })}</p>
                <ul className="list-disc space-y-1 pl-5">
                  {move.changes.map((c) => {
                    const cond = c.factor !== "sector" && c.factor !== "kyc_tier" ? levelCondition(c.factor, c.to) : null;
                    return (
                      <li key={c.factor}>
                        {t("score.moveChange", { factor: t(`score.factorName.${c.factor}`), from: c.from, to: c.to })}
                        {cond ? <span className="text-muted-foreground"> ({t(`score.moveCondition.${cond.direction}`, { value: unitValue(cond.unit, cond.value) })})</span> : null}
                      </li>
                    );
                  })}
                </ul>
                {!move.actionable ? <p className="text-xs text-muted-foreground">{t("score.moveFixed")}</p> : null}
                <p className="num text-xs text-muted-foreground">
                  {t(`band.${v.band}`)}{f.colon}{BAND_RANGES[v.band].min}–{BAND_RANGES[v.band].max}
                </p>
              </>
            ) : (
              <p>{t("score.moveNone")}</p>
            )}
          </div>
        </Panel>
        <Panel title={t("ai.kind.score_explanation")} hint={t("ai.humanDecides")}>
          <div className="space-y-3 px-4 py-3">
            {explanation ? <DraftCard draft={explanation} evidenceRefs={refs} compact /> : <p className="text-sm text-muted-foreground">{t("ai.none")}</p>}
            {can.draft ? (
              <Button type="button" variant="outline" className="tap" disabled={busy} onClick={explain}>
                {busy ? t("ai.generating") : t("merchant.explainScore")}
              </Button>
            ) : null}
          </div>
        </Panel>
        {can.propose && v.m.status === "active" ? (
          <Panel title={t("score.override")} hint={t("score.overrideNote")}>
            <div className="space-y-3 px-4 py-3">
              <BlockList blocks={blocks} title="block.title" />
              <div className="space-y-1.5">
                <Label htmlFor="override-band">{t("score.overrideBand")}</Label>
                <Select value={band} onValueChange={(x) => setBand(x as Band)}>
                  <SelectTrigger id="override-band" className="tap w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BANDS.map((b) => (
                      <SelectItem key={b} value={b}>
                        {t(`band.${b}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="override-reason">{t("score.overrideReason")}</Label>
                <Textarea id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
              </div>
              <Button type="button" className="tap" disabled={busy || band === v.band || reason.trim().length < 10} onClick={propose}>
                {t("decisions.submit")}
              </Button>
            </div>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

function DecisionsTab({ v }: { v: MerchantView }) {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const text = useProposalText();
  const { data } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const rows = data.filter((d) => d.merchant_id === v.m.id);
  return (
    <Panel title={t("merchant.tabs.decisions")}>
      {rows.length === 0 ? (
        <Empty>{t("merchant.decisionsNone")}</Empty>
      ) : (
        <ul className="divide-y">
          {rows.map((d) => (
            <li key={d.id}>
              <Link to="/decisions" search={{ id: d.id, tab: "all" }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-accent">
                <span className="min-w-0">
                  <span className="num block text-xs text-muted-foreground">
                    {d.ref} · {td(`decisionKind.${d.kind}`)} · {f.date(d.created_at)}
                  </span>
                  <span className="block text-sm">{text(d.proposal)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {d.maker_name}
                    {d.checker_name ? ` → ${d.checker_name}` : ""}
                  </span>
                </span>
                <DecisionStatusTag status={d.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function LogTab({ v }: { v: MerchantView }) {
  const desk = useDesk();
  const { t } = useI18n();
  const { data } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const rows = data.filter((a) => a.merchant_id === v.m.id);
  return <Panel title={t("merchant.tabs.log")}>{rows.length === 0 ? <Empty>{t("merchant.logNone")}</Empty> : <AuditTimeline rows={rows} />}</Panel>;
}
