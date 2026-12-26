import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BandTag, Empty, PageHeader, PageLoading, Panel, Stat } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { useDeskFn } from "@/lib/desk/actions";
import { decisionsQuery, merchantYearQuery, portfolioQuery, portfolioTrendQuery, startLoading } from "@/lib/desk/queries";
import { raisesOf, reserveComing, triggerText, type Raise } from "@/lib/desk/raises";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { MerchantView } from "@/lib/desk/portfolio";
import { MAX_BULK_LOSSES, RAISE_RULES, ledgerOf, portfolioLedger, type Ledger } from "@/lib/risk";
import { addDays } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/deliveries")({
  validateSearch: z.object({ m: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.delivery.title} · ${en.app.name}` }, { name: "description", content: en.delivery.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery]),
  component: DeliveriesPage,
});

/** What falls due in each step, and the money still open before it: the part the reserve covers, and the part it does not. */
function LedgerChart({ ledger }: { ledger: Ledger }) {
  const { t } = useI18n();
  const f = useFmt();
  const open = (i: number) => ledger.steps[i]!.left + ledger.steps[i]!.due;
  const top = Math.max(1, open(0));
  return (
    <figure className="px-4 pb-3 pt-4">
      <div className="flex h-44 items-end gap-1.5 border-b border-foreground" aria-hidden="true">
        {ledger.steps.map((s, i) => (
          <div key={s.from} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-0.5" title={`${f.date(s.from)}${f.colon}${f.eur(open(i))}`}>
            <div className="uncovered-fill" style={{ height: `${(s.uncovered / top) * 97}%` }} />
            <div className="bg-water" style={{ height: `${((open(i) - s.uncovered) / top) * 97}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{f.date(ledger.steps[0]!.from)}</span>
        <span>{f.date(ledger.last)}</span>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-2">
          <span className="uncovered-fill size-3" aria-hidden="true" />
          {t("delivery.legendOpen")}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 bg-water" aria-hidden="true" />
          {t("delivery.legendCovered")}
        </span>
      </figcaption>
    </figure>
  );
}

function MerchantLedger({ v, today }: { v: MerchantView; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  const year = useQuery(merchantYearQuery(v.m.id, today));
  if (!year.data) return year.isError ? <Empty>{t("common.loadFailed")}</Empty> : <PageLoading />;
  const reserve = v.exposure.reserveHeld;
  const ledger = ledgerOf(year.data, today, reserve);
  if (!ledger.steps.length) return <Empty>{t("delivery.nothing")}</Empty>;
  const usual = v.exposure.futureDelivery;
  const apart = Math.abs(ledger.total - usual) > usual * 0.1;
  const cell = "px-4 py-2";
  return (
    <>
      <p className="px-4 pt-3 text-sm">
        {t("delivery.sentence", { total: f.eur(ledger.total), last: f.date(ledger.last), reserve: f.eur(reserve) })} {apart ? t(ledger.total > usual ? "delivery.moreThanUsual" : "delivery.lessThanUsual", { usual: f.eur(usual) }) : null}
      </p>
      <LedgerChart ledger={ledger} />
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-y bg-muted text-xs text-muted-foreground">
            <tr>
              <th className={cn(cell, "font-medium")}>{t("delivery.col.when")}</th>
              <th className={cn(cell, "text-right font-medium")}>{t("delivery.col.due")}</th>
              <th className={cn(cell, "text-right font-medium")}>{t("delivery.col.left")}</th>
              <th className={cn(cell, "text-right font-medium")}>{t("delivery.col.uncovered")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ledger.steps.map((s) => (
              <tr key={s.from}>
                <td className={cell}>{t("delivery.range", { from: f.date(s.from), to: f.date(s.to) })}</td>
                <td className={cn(cell, "num text-right")}>{f.eur(s.due)}</td>
                <td className={cn(cell, "num text-right")}>{f.eur(s.left)}</td>
                <td className={cn(cell, "num text-right", s.uncovered > 0.5 && "font-medium text-act")}>{f.eur(s.uncovered)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DeliveriesPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, locale } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const send = useDeskFn("sendRaises");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const trends = useQuery(portfolioTrendQuery(desk.workspaceId));
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const later = p.active.filter((v) => v.exposure.futureDelivery >= 1).sort((a, b) => b.exposure.futureDelivery - a.exposure.futureDelivery);
  const all = portfolioLedger(later.map((v) => ({ perDay: v.inputs.avgDailyOnlineSales30 * v.inputs.shareDeliveredLater, days: v.inputs.avgDaysToDelivery, reserve: v.exposure.reserveHeld })), p.today);
  const month = all.steps.reduce((s, x) => s + (x.from < addDays(p.today, 28) ? x.due : 0), 0);
  const open = later.reduce((s, v) => s + Math.max(0, v.exposure.futureDelivery - v.exposure.reserveHeld), 0);
  const raises = trends.data ? raisesOf(p, trends.data, decisions) : [];
  const batch = raises.filter((x) => !x.byHand);
  const picked = batch.filter((x) => !skipped.includes(x.v.m.id)).slice(0, MAX_BULK_LOSSES);
  const v = p.active.find((x) => x.m.id === search.m) ?? raises[0]?.v ?? later[0];
  const show = (m: string) => navigate({ to: ".", search: { m }, replace: true, resetScroll: false });

  const onSend = async () => {
    setBusy(true);
    await act(() => send({ data: { merchantIds: picked.map((x) => x.v.m.id), locale } }), { success: (r) => (r.failed ? t("delivery.sentSome", { n: r.done.length, failed: r.failed }) : t("delivery.sent", { n: r.done.length })) });
    setBusy(false);
  };
  const row = (x: Raise) => (
    <li key={x.v.m.id} className={cn("flex items-start gap-3 px-4 py-3 text-sm", x.v.m.id === v?.m.id && "bg-accent")}>
      {x.byHand ? <span className="w-4 shrink-0" /> : <Checkbox className="mt-0.5" aria-label={x.v.m.name} disabled={!can.propose} checked={!skipped.includes(x.v.m.id)} onCheckedChange={(on) => setSkipped((l) => (on ? l.filter((id) => id !== x.v.m.id) : [...l, x.v.m.id]))} />}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3">
          <button type="button" onClick={() => show(x.v.m.id)} className="text-left font-medium underline-offset-4 hover:underline">
            {x.v.m.name}
          </button>
          <span className="num">
            {f.eur(x.from)} → {f.eur(x.to)}
          </span>
        </p>
        {x.triggers.map((y) => (
          <p key={y.kind} className="text-xs text-muted-foreground">
            {triggerText(y, locale)}
          </p>
        ))}
        {x.byHand ? (
          <p className="text-xs">
            {t("delivery.byHand")}{" "}
            {can.propose ? (
              <Link to="/propose" search={{ merchant: x.v.m.id }} className="font-medium underline underline-offset-4">
                {t("merchant.proposeReserve")}
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
  return (
    <>
      <PageHeader title={t("delivery.title")} lead={t("delivery.lead")} />
      <div className="grid gap-px border bg-border sm:grid-cols-3 [&>*]:bg-card">
        <Stat label={t("delivery.stat.open")} value={f.eur(all.total)} sub={t("delivery.stat.openSub", { n: later.length })} />
        <Stat label={t("delivery.stat.month")} value={f.eur(month)} sub={t("delivery.stat.monthSub")} />
        <Stat label={t("delivery.stat.uncovered")} value={f.eur(open)} sub={t("delivery.stat.uncoveredSub")} />
      </div>
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
        <Panel title={t("delivery.raisesTitle")} hint={t("delivery.raisesHint")}>
          {trends.isPending ? <Empty>{t("common.loading")}</Empty> : trends.isError || !trends.data ? <Empty>{t("common.loadFailed")}</Empty> : raises.length === 0 ? <Empty>{t("delivery.raisesNone")}</Empty> : null}
          <ul className="divide-y">{raises.map(row)}</ul>
          {batch.length ? (
            <div className="space-y-2 border-t px-4 py-3 text-sm">
              {can.propose ? (
                <Button type="button" className="tap" disabled={busy || picked.length === 0} onClick={onSend}>
                  {t("delivery.send", { n: picked.length })}
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">{t("delivery.sendNote")}</p>
            </div>
          ) : null}
        </Panel>
        <div className="min-w-0 space-y-6">
          {v ? (
            <Panel
              title={v.m.name}
              hint={t("delivery.ledgerHint", { days: f.num(v.inputs.avgDaysToDelivery) })}
              actions={
                <span className="flex items-center gap-3 text-sm">
                  <BandTag band={v.band} />
                  <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="underline underline-offset-4">
                    {t("exposure.action.openMerchant")}
                  </Link>
                </span>
              }
            >
              <MerchantLedger key={v.m.id} v={v} today={p.today} />
            </Panel>
          ) : null}
          <Panel title={t("delivery.biggest")}>
            <ul className="divide-y text-sm">
              {later.slice(0, 8).map((x) => (
                <li key={x.m.id}>
                  <button type="button" aria-current={x.m.id === v?.m.id ? "true" : undefined} onClick={() => show(x.m.id)} className={cn("flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left hover:bg-accent", x.m.id === v?.m.id && "bg-accent")}>
                    <span>{x.m.name}</span>
                    <span className="num whitespace-nowrap">
                      {f.eur(x.exposure.futureDelivery)} <span className="text-xs text-muted-foreground">{t("delivery.held", { x: f.eur(reserveComing(x)) })}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
      <Panel title={t("delivery.rulesTitle")} className="mt-6">
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          {(["triggers", "amount", "people", "average", "reserve"] as const).map((k) => (
            <li key={k}>{t(`delivery.rule.${k}`, { growth: f.pct(RAISE_RULES.growth), growthMin: f.eur(RAISE_RULES.growthMin), longer: f.pct(RAISE_RULES.longer), thinMin: f.eur(RAISE_RULES.thinMin), rolling: f.pct(RAISE_RULES.maxRolling), minRaise: f.eur(RAISE_RULES.minRaise) })}</li>
          ))}
          <li>
            {t("closure.sources")}{" "}
            <a href="https://www.occ.gov/publications-and-resources/publications/comptrollers-handbook/files/merchant-processing/pub-ch-merchant-processing.pdf" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              OCC, Merchant Processing (2014)
            </a>
            .
          </li>
        </ul>
      </Panel>
    </>
  );
}
