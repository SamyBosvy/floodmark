import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { BandTag, Empty, PageHeader, Panel } from "@/components/desk/bits";
import { DrillPicture, useRise } from "@/components/desk/DrillPicture";
import { GroupDrill } from "@/components/desk/GroupDrill";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { SCENARIOS, runDrill, type Prevention, type Scenario } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/drill")({
  validateSearch: z.object({ merchant: z.string().optional(), scenario: z.string().optional(), group: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.drill.title} · ${en.app.name}` }, { name: "description", content: en.drill.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: DrillPage,
});

function DrillPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const scenario: Scenario = SCENARIOS.includes(search.scenario as Scenario) ? (search.scenario as Scenario) : "fails_today";
  const grouped = search.group !== undefined;
  return (
    <>
      <PageHeader title={t("drill.title")} lead={t(grouped ? "drill.group.lead" : "drill.lead")} />
      <div role="tablist" className="mb-4 inline-flex border">
        {([false, true] as const).map((g) => (
          <button
            key={String(g)}
            type="button"
            role="tab"
            aria-selected={grouped === g}
            onClick={() => navigate({ to: ".", search: { scenario: search.scenario, ...(g ? { group: "sector:travel" } : {}) }, replace: true })}
            className={cn("tap px-3 text-sm font-medium", grouped === g ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
          >
            {t(g ? "drill.group.tab" : "drill.group.tabOne")}
          </button>
        ))}
      </div>
      {search.group !== undefined ? <GroupDrill p={p} group={search.group} scenario={scenario} onChange={(patch) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true })} /> : <MerchantDrill />}
    </>
  );
}

function MerchantDrill() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const ordered = [...p.active].sort((a, b) => (b.m.story ? 1 : 0) - (a.m.story ? 1 : 0) || b.exposure.uncovered - a.exposure.uncovered);
  const v = p.active.find((x) => x.m.id === search.merchant) ?? p.active.find((x) => x.m.story === "fjord") ?? ordered[0];
  const scenario: Scenario = SCENARIOS.includes(search.scenario as Scenario) ? (search.scenario as Scenario) : "fails_today";
  const { ran, progress, run, reset } = useRise();
  const [reserve, setReserve] = useState<number | null>(null);

  // A new merchant or scenario is a new drill.
  useEffect(() => {
    reset();
    setReserve(null);
  }, [v?.m.id, scenario, reset]);

  if (!v) {
    return (
      <Panel>
        <Empty>{t("common.noRows")}</Empty>
      </Panel>
    );
  }
  const held = v.exposure.reserveHeld;
  const r = runDrill(v.drill, scenario, reserve ?? undefined, p.thresholds);
  const e = r.exposure;
  const prevents = r.preventions.filter((x) => x.uncoveredAfter <= 0);
  const reduces = r.preventions.filter((x) => x.uncoveredAfter > 0);
  // Northwind's own rule is the band target; when that is already held, only the full amount helps.
  const toPropose = r.preventions.find((x) => x.kind === "band_reserve") ?? r.preventions.find((x) => x.kind === "full_reserve");
  const preventionText = (x: Prevention) =>
    x.kind === "payout_delay" ? t("drill.prevent.payout_delay", { days: f.days(x.days) })
    : x.kind === "limit" ? t("drill.prevent.limit", { amount: f.eur(x.monthlySalesLimit) })
    : t(`drill.prevent.${x.kind}`, { amount: f.eur(x.amount), band: v.band });

  const level = e.ead * progress;
  const shownUncovered = Math.max(0, level - e.reserveHeld);
  const sliderMax = Math.max(Math.ceil((e.ead * 1.2) / 1000) * 1000, held, 1000);
  const set = (patch: { merchant?: string; scenario?: string }) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="drill-merchant">{t("drill.merchant")}</Label>
          <Select value={v.m.id} onValueChange={(id) => set({ merchant: id })}>
            <SelectTrigger id="drill-merchant" className="tap bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ordered.map((x) => (
                <SelectItem key={x.m.id} value={x.m.id}>
                  {x.m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="drill-scenario">{t("drill.scenario")}</Label>
          <Select value={scenario} onValueChange={(s) => set({ scenario: s })}>
            <SelectTrigger id="drill-scenario" className="tap bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SCENARIOS.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`drill.scenarios.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" onClick={run} className="h-12 px-6 text-base">
          {t(ran ? "drill.rerun" : "drill.run")}
        </Button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(`drill.scenarioHelp.${scenario}`, { days: p.thresholds.drillDeliveryStopDays, share: f.pct(p.thresholds.drillCardTestingShare), pct: f.pct(p.thresholds.drillHolidayMultiplier - 1) })}
      </p>

      <section className="mt-5 border bg-card" aria-label={t("drill.title")}>
        <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="border-b p-4 lg:border-b-0 lg:border-r">
            <DrillPicture exposure={e.ead} level={level} reserve={e.reserveHeld} ran={ran} />
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="drill-reserve">{t("drill.slider")}</Label>
                <span className="num text-sm font-medium">{f.eur(e.reserveHeld)}</span>
              </div>
              <Slider id="drill-reserve" min={0} max={sliderMax} step={500} value={[e.reserveHeld]} onValueChange={(x) => setReserve(x[0] ?? held)} aria-label={t("drill.slider")} className="py-3" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{t("drill.sliderHint")}</p>
                {reserve !== null && reserve !== held ? (
                  <button type="button" onClick={() => setReserve(null)} className="min-h-11 text-sm font-medium text-primary underline underline-offset-4">
                    {t("drill.resetReserve")}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-col justify-center gap-4 p-5" aria-live="polite">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold">{v.m.name}</span>
              <BandTag band={v.band} />
            </div>
            {ran ? (
              <>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("drill.uncoveredLoss")}</p>
                  <p className={cn("num mt-1 text-5xl font-medium", shownUncovered > 0 && "text-act")}>{f.eur(shownUncovered)}</p>
                </div>
                <p className="text-base">{e.uncovered > 0 ? t("drill.headline", { uncovered: f.eur(e.uncovered), share: f.pct(e.coveredShare) }) : t("drill.headlineCovered", { exposure: f.eur(e.ead) })}</p>
                <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">{t("drill.exposure")}</dt>
                    <dd className="num text-lg font-medium">{f.eur(e.ead)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t("term.expectedLoss")}</dt>
                    <dd className="num text-lg font-medium">{f.eur(e.expectedLoss)}</dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="text-base text-muted-foreground">{t("drill.notRun")}</p>
            )}
          </div>
        </div>
      </section>

      {ran ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Panel title={t("drill.waitingTitle")}>
            {r.waiting.length === 0 || e.futureDelivery <= 0 ? (
              <Empty>{t("drill.waitingNone")}</Empty>
            ) : (
              <>
                <p className="border-b px-4 py-3 text-sm">{t("drill.waitingTotal", { n: f.num(r.waitingCustomers), value: f.eur(e.futureDelivery) })}</p>
                <ul className="divide-y">
                  {r.waiting.map((b) => (
                    <li key={b.fromDay} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2 text-sm">
                      <span>
                        {t("drill.waitingRow", { from: b.fromDay, to: b.toDay })}
                        <span className="block text-xs text-muted-foreground">{t("drill.waitingCustomers", { n: f.num(b.customers) })}</span>
                      </span>
                      <span className="num">{f.eur(b.value)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
          <Panel>
            <div className="divide-y">
              <div className="px-4 py-4">
                <h2 className="text-sm font-semibold">{t("drill.coversTitle")}</h2>
                <p className="num mt-1 text-2xl font-medium">{f.eur(r.reserveCovers)}</p>
                <p className="text-xs text-muted-foreground">{f.pct(e.coveredShare)}</p>
              </div>
              <div className="px-4 py-4">
                <h2 className="text-sm font-semibold">{t("drill.paysTitle")}</h2>
                <p className={cn("num mt-1 text-2xl font-medium", r.northwindPays > 0 && "text-act")}>{f.eur(r.northwindPays)}</p>
                <p className="text-xs text-muted-foreground">{t("formula.uncovered")}</p>
              </div>
            </div>
          </Panel>
          <Panel title={t("drill.preventTitle")}>
            <div className="space-y-3 px-4 py-3">
              {r.preventions.length === 0 ? (
                <p className="text-sm">{t("drill.preventNone")}</p>
              ) : (
                <ul className="list-disc space-y-1.5 pl-5 text-sm">
                  {prevents.map((x) => (
                    <li key={x.kind}>{preventionText(x)}</li>
                  ))}
                </ul>
              )}
              {reduces.length > 0 ? (
                <div className="border-t pt-3">
                  <h3 className="text-sm font-semibold">{t("drill.reduceTitle")}</h3>
                  <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-sm">
                    {reduces.map((x) => (
                      <li key={x.kind}>
                        {preventionText(x)} <span className="font-medium text-act">{t("drill.preventLeaves", { amount: f.eur(x.uncoveredAfter) })}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {can.propose && toPropose && "amount" in toPropose ? (
                <Button asChild className="tap">
                  <Link to="/propose" search={{ merchant: v.m.id, option: "fixed", amount: toPropose.amount, scenario }}>
                    {t("drill.toProposal", { amount: f.eur(toPropose.amount) })}
                  </Link>
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">{t("drill.inMemory")}</p>
            </div>
          </Panel>
        </div>
      ) : null}
    </>
  );
}
