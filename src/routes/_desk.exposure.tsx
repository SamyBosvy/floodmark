import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { BandTag, Empty, ExposureBar, FormulaTip, PageHeader, Panel, Stat } from "@/components/desk/bits";
import { TrendChart } from "@/components/desk/TrendChart";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { scamCasesOf, scamStage } from "@/lib/desk/scam-log";
import { closingRisk } from "@/lib/desk/closure-log";
import { fitsCalculator } from "@/lib/desk/memo";
import { auditQuery, decisionsQuery, disputesQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { usePortfolioTrends } from "@/lib/desk/trends";
import { diffDays } from "@/lib/format";
import type { Portfolio } from "@/lib/desk/portfolio";
import { BANDS, snapshotAgeDays, sumTrends, trendRatio, weekChange, type TrendPoint } from "@/lib/risk";

export const Route = createFileRoute("/_desk/exposure")({
  head: () => ({ meta: [{ title: `${en.exposure.title} · ${en.app.name}` }, { name: "description", content: en.exposure.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, disputesQuery, decisionsQuery]),
  component: ExposurePage,
});

/** What moved since the same day last week, and which merchants moved it most. */
function WeekChange({ p, trends }: { p: Portfolio; trends: Map<string, TrendPoint[]> }) {
  const { t } = useI18n();
  const f = useFmt();
  const { change, before, movers } = weekChange(trends);
  const name = new Map(p.active.map((v) => [v.m.id, v.m.name]));
  const signed = (v: number) => `${v > 0 ? "+" : "−"}${f.eur(Math.abs(v))}`;
  if (Math.abs(change) < 0.5) return <p className="mt-3 text-sm">{t("exposure.week.same")}</p>;
  return (
    <p className="mt-3 text-sm">
      <span className="font-medium">{t(change > 0 ? "exposure.week.up" : "exposure.week.down", { amount: f.eur(Math.abs(change)), share: f.pct(before > 0 ? Math.abs(change) / before : 0, 1) })}</span>{" "}
      {t("exposure.week.movers")}{" "}
      {movers.map((x, i) => (
        <span key={x.id}>
          {i > 0 ? ", " : ""}
          <Link to="/merchants/$merchantId" params={{ merchantId: x.id }} className="underline underline-offset-4">
            {name.get(x.id)}
          </Link>{" "}
          <span className="num whitespace-nowrap">{signed(x.change)}</span>
        </span>
      ))}
      .
    </p>
  );
}

/** Where the uncovered money sits. Each row opens the merchants behind it. */
function Split({ p }: { p: Portfolio }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const add = (rows: Portfolio["active"]) => ({
    n: rows.length,
    ead: rows.reduce((s, v) => s + v.exposure.ead, 0),
    covered: rows.reduce((s, v) => s + Math.min(v.exposure.reserveHeld, v.exposure.ead), 0),
    uncovered: rows.reduce((s, v) => s + v.exposure.uncovered, 0),
  });
  const sectors = [...new Set(p.active.map((v) => v.m.sector))].map((k) => ({ key: k, name: td(`sector.${k}`), search: { sector: k }, ...add(p.active.filter((v) => v.m.sector === k)) })).sort((a, b) => b.uncovered - a.uncovered);
  const bands = BANDS.map((k) => ({ key: k, name: t(`band.${k}`), search: { band: k }, ...add(p.active.filter((v) => v.band === k)) }));
  return (
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
      {(
        [
          ["exposure.split.sector", sectors],
          ["exposure.split.band", bands],
        ] as const
      ).map(([title, rows]) => {
        const max = Math.max(1, ...rows.map((r) => r.ead));
        return (
          <Panel key={title} title={t(title)} hint={t("exposure.topHint")}>
            <ul className="divide-y">
              {rows.map((r) => (
                <li key={r.key}>
                  <Link to="/merchants" search={r.search} className="block px-4 py-2.5 hover:bg-accent">
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium">{r.name}</span> <span className="text-xs text-muted-foreground">{t("merchants.count", { n: r.n })}</span>
                      </span>
                      <span className="num shrink-0 font-medium">{f.eur(r.uncovered)}</span>
                    </span>
                    <span className="mt-1.5 block">
                      <ExposureBar exposure={r.ead} reserve={r.covered} max={max} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}

interface Need {
  key: string;
  text: string;
  action: React.ReactNode;
}

function ExposurePage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: disputes } = useSuspenseQuery(disputesQuery(desk.workspaceId));
  const { data: audit } = useQuery(auditQuery(desk.workspaceId));
  const closing = closingRisk(p, audit ?? []);
  // Scam alerts whose 72 hours are running and that nobody has started on.
  const scams = scamCasesOf(audit ?? []).filter((c) => scamStage(c) === "waiting");
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const trends = usePortfolioTrends(p);
  const total = trends ? sumTrends([...trends.values()]) : null;
  const byId = new Map(p.merchants.map((v) => [v.m.id, v]));
  const top = [...p.active].sort((a, b) => b.exposure.uncovered - a.exposure.uncovered).slice(0, 10);
  const max = Math.max(1, ...top.map((v) => v.exposure.ead));
  const coverShare = p.totals.ead > 0 ? Math.min(1, p.totals.reserveHeld / p.totals.ead) : 1;
  const linkClass = "inline-flex min-h-11 items-center whitespace-nowrap text-sm font-medium text-primary underline underline-offset-4";

  // At most five items, the most urgent kind first, each with its reason in one sentence.
  const needs: Need[] = [];
  const pending = new Set(decisions.filter((d) => d.status === "Submitted").map((d) => d.merchant_id));
  for (const v of p.active.filter((x) => x.cardTesting.alert).slice(0, 1)) {
    needs.push({
      key: `ct-${v.m.id}`,
      text: t("exposure.need.cardTesting", { name: v.m.name, failed: f.num(v.cardTesting.failed), day: f.date(v.cardTesting.day), multiple: f.num(v.cardTesting.multiple) }),
      action: (
        <Link to="/drill" search={{ merchant: v.m.id, scenario: "card_testing" }} className={linkClass}>
          {t("exposure.action.drill")}
        </Link>
      ),
    });
  }
  const due = disputes.filter((d) => d.type === "dispute" && d.status === "open" && diffDays(d.reply_deadline, p.today) <= p.thresholds.disputeDueRedDays && diffDays(d.reply_deadline, p.today) >= 0)[0];
  if (due) {
    needs.push({
      key: `du-${due.id}`,
      text: t("exposure.need.disputeDue", { name: byId.get(due.merchant_id)?.m.name ?? "", ref: due.ref, when: f.rel(due.reply_deadline, p.today) }),
      action: (
        <Link to="/disputes" search={{ d: due.id }} className={linkClass}>
          {t("exposure.action.openDispute")}
        </Link>
      ),
    });
  }
  const waiting = decisions.filter((d) => d.status === "Submitted").sort((a, b) => (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""))[0];
  if (waiting) {
    needs.push({
      key: `pe-${waiting.id}`,
      text: t("exposure.need.pending", { ref: waiting.ref, name: byId.get(waiting.merchant_id)?.m.name ?? "", days: f.days(Math.max(1, diffDays(p.today, (waiting.submitted_at ?? waiting.created_at).slice(0, 10)))) }),
      action: (
        <Link to="/decisions" search={{ id: waiting.id }} className={linkClass}>
          {t("exposure.action.review")}
        </Link>
      ),
    });
  }
  // A draft on old data cannot be submitted as it stands. The one with the most money uncovered comes first.
  const stale = decisions
    .filter((d) => d.status === "Draft" && !pending.has(d.merchant_id) && snapshotAgeDays(d.snapshot_date, p.today) > p.thresholds.snapshotMaxAgeDays)
    .flatMap((d) => {
      const v = p.active.find((x) => x.m.id === d.merchant_id);
      return v && v.exposure.uncovered > 0 ? [{ d, v }] : [];
    })
    .sort((a, b) => b.v.exposure.uncovered - a.v.exposure.uncovered)[0];
  if (stale) {
    needs.push({
      key: `st-${stale.d.id}`,
      text: t("exposure.need.staleDraft", { name: stale.v.m.name, ref: stale.d.ref, uncovered: f.eur(stale.v.exposure.uncovered), age: f.days(snapshotAgeDays(stale.d.snapshot_date, p.today)) }),
      action: can.propose && fitsCalculator(stale.d.proposal) ? (
        <Link to="/propose" search={{ decision: stale.d.id }} className={linkClass}>
          {t("exposure.action.updateDraft")}
        </Link>
      ) : (
        <Link to="/decisions" search={{ id: stale.d.id, tab: "all" }} className={linkClass}>
          {t("exposure.action.review")}
        </Link>
      ),
    });
  }
  const ratio = p.active.filter((v) => v.monitor.northwind === "act" && !v.cardTesting.alert).sort((a, b) => b.monitor.visaRatio - a.monitor.visaRatio)[0];
  if (ratio) {
    needs.push({
      key: `ra-${ratio.m.id}`,
      text: t("exposure.need.ratio", { name: ratio.m.name, ratio: f.pct(Math.max(ratio.monitor.visaRatio, ratio.monitor.mcRatio), 1), events: ratio.monitor.northwindEvents, line: f.pct(p.thresholds.nwAct, 1) }),
      action: (
        <Link to="/merchants/$merchantId" params={{ merchantId: ratio.m.id }} search={{ tab: "disputes" }} className={linkClass}>
          {t("exposure.action.openMerchant")}
        </Link>
      ),
    });
  }
  for (const v of top.filter((x) => (x.band === "D" || x.band === "E") && x.exposure.uncovered > 0 && !pending.has(x.m.id) && x.m.id !== stale?.v.m.id)) {
    if (needs.length >= 5) break;
    needs.push({
      key: `un-${v.m.id}`,
      text: t("exposure.need.highUncovered", { name: v.m.name, uncovered: f.eur(v.exposure.uncovered), band: v.band, share: f.pct(v.exposure.coveredShare) }),
      action: can.propose ? (
        <Link to="/propose" search={{ merchant: v.m.id }} className={linkClass}>
          {t("exposure.action.propose")}
        </Link>
      ) : (
        <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className={linkClass}>
          {t("exposure.action.openMerchant")}
        </Link>
      ),
    });
  }

  const tip = (key: "formula.ead" | "formula.uncovered" | "formula.expectedLoss", label: string) => (
    <FormulaTip formulaKey={key} label={label}>
      <p className="mt-2 text-xs text-muted-foreground">{t("formula.portfolio")}</p>
      {key === "formula.expectedLoss" ? <p className="mt-1 text-xs text-muted-foreground">{t("common.pdNote")}</p> : null}
    </FormulaTip>
  );

  return (
    <>
      <PageHeader title={t("exposure.title")} lead={t("exposure.lead")} />
      <section data-tour="totals" className="grid grid-cols-2 divide-x divide-y border bg-card lg:grid-cols-4 lg:divide-y-0" aria-label={t("exposure.title")}>
        <Stat label={t("term.ead")} value={f.eur(p.totals.ead)} sub={t("exposure.activeCount", { n: p.active.length })} tip={tip("formula.ead", t("term.ead"))} />
        <Stat label={t("term.reserves")} value={f.eur(p.totals.reserveHeld)} sub={t("exposure.reservesCover", { share: f.pct(coverShare) })} />
        <Stat label={t("term.uncovered")} value={f.eur(p.totals.uncovered)} tip={tip("formula.uncovered", t("term.uncovered"))} emphasis />
        <Stat label={t("term.expectedLoss")} value={f.eur(p.totals.expectedLoss)} sub={t("common.pdNote")} tip={tip("formula.expectedLoss", t("term.expectedLoss"))} />
      </section>
      {scams.length > 0 ? (
        <p className="mt-3 border border-act bg-act-soft px-4 py-2 text-sm">
          {t("scam.exposureNote", { n: scams.length, at: f.dateTime(scams[0]!.due) })}{" "}
          <Link to="/scams" className="font-medium underline underline-offset-4">
            {t("scam.title")}
          </Link>
        </p>
      ) : null}
      {closing.count > 0 ? (
        <p className="mt-3 border border-watch bg-watch-soft px-4 py-2 text-sm">
          {t("closure.exposureNote", { n: closing.count, amount: f.eur(closing.uncovered) })}{" "}
          <Link to="/closures" className="font-medium underline underline-offset-4">
            {t("closure.title")}
          </Link>
        </p>
      ) : null}
      {trends ? <WeekChange p={p} trends={trends} /> : null}

      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={t("exposure.topTitle")} hint={t("exposure.topHint")}>
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-b px-4 py-2 text-xs text-muted-foreground" aria-hidden="true">
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-5 bg-water" />
              {t("exposure.legendExposure")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-5 bg-foreground" />
              {t("exposure.legendReserve")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="uncovered-fill h-3 w-5" />
              {t("exposure.legendUncovered")}
            </span>
          </div>
          <ol className="divide-y">
            {top.map((v) => (
              <li key={v.m.id} className="px-4 py-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="truncate text-sm font-medium underline-offset-4 hover:underline">
                      {v.m.name}
                    </Link>
                    <BandTag band={v.band} />
                  </div>
                  <span className="num shrink-0 text-sm font-medium">{f.eur(v.exposure.uncovered)}</span>
                </div>
                <div className="mt-2">
                  <ExposureBar exposure={v.exposure.ead} reserve={v.exposure.reserveHeld} max={max} />
                </div>
                <p className="num mt-1 text-xs text-muted-foreground">
                  {t("term.ead")} {f.eur(v.exposure.ead)} · {t("term.reserve")} {f.eur(v.exposure.reserveHeld)} ({f.pct(v.exposure.coveredShare)})
                </p>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel className="order-first self-start xl:order-none" title={t("exposure.needsTitle")}>
          {needs.length === 0 ? (
            <Empty>{t("exposure.needsNone")}</Empty>
          ) : (
            <ol className="divide-y">
              {needs.slice(0, 5).map((n, i) => (
                <li key={n.key} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 px-4 py-3">
                  <span className="num text-sm text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-sm">{n.text}</p>
                    {n.action}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
      <Split p={p} />
      {total ? (
        <Panel className="mt-6" title={t("trend.title")} hint={`${t("trend.portfolioHint")} ${t("trend.hint")}`}>
          <div className="grid divide-y @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
            <TrendChart title={t("term.ead")} points={total.map((x) => ({ date: x.date, value: x.exposure }))} format={f.eur} />
            <TrendChart title={t("trend.sales")} points={total.map((x) => ({ date: x.date, value: x.sales }))} format={f.eur} />
            <TrendChart title={t("trend.ratio")} points={total.map((x) => ({ date: x.date, value: trendRatio(x) }))} format={(x) => f.pct(x, 2)} />
          </div>
        </Panel>
      ) : null}
    </>
  );
}
