import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { BandTag, Empty, PageHeader, Panel } from "@/components/desk/bits";
import { DrillPicture, useRise } from "@/components/desk/DrillPicture";
import { GroupDrill } from "@/components/desk/GroupDrill";
import { MerchantSelect } from "@/components/desk/MerchantSelect";
import { ScenarioCompare } from "@/components/desk/ScenarioCompare";
import { Shareable, fileName } from "@/components/desk/ShareDrill";
import { FIRST_CUSTOM, ScenarioSelect, ShockEditor, readChoice, shockFor, useCustomShock, useScenarioText } from "@/components/desk/Shock";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import type { Portfolio } from "@/lib/desk/portfolio";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { preventionOutcome, runDrill, type Prevention } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/drill")({
  validateSearch: z.object({ merchant: z.string().optional(), scenario: z.string().optional(), group: z.string().optional(), compare: z.string().optional(), with: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.drill.title} · ${en.app.name}` }, { name: "description", content: en.drill.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: DrillPage,
});

const MODES = ["one", "many", "side"] as const;
const TAB = { one: "drill.group.tabOne", many: "drill.group.tab", side: "drill.side.tab" } as const;
const LEAD = { one: "drill.lead", many: "drill.group.lead", side: "drill.side.lead" } as const;

/** The merchants in the order the drill offers them, and the one it is on. */
function pickMerchant(p: Portfolio, id: string | undefined) {
  const ordered = [...p.active].sort((a, b) => (b.m.story ? 1 : 0) - (a.m.story ? 1 : 0) || b.exposure.uncovered - a.exposure.uncovered);
  return { ordered, v: p.active.find((x) => x.m.id === id) ?? p.active.find((x) => x.m.story === "fjord") ?? ordered[0] };
}

function DrillPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const mode = search.compare !== undefined ? "side" : search.group !== undefined ? "many" : "one";
  const { ordered, v } = pickMerchant(p, search.merchant);
  const [left, right] = (search.compare ?? "").split(".");
  const set = (patch: Partial<typeof search>) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true, resetScroll: false });
  return (
    <>
      <div className="print:hidden">
        <PageHeader title={t("drill.title")} lead={t(LEAD[mode])} />
        <div role="tablist" className="mb-4 inline-flex border">
          {MODES.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              aria-selected={mode === x}
              onClick={() => navigate({ to: ".", search: { merchant: search.merchant, scenario: search.scenario, with: search.with, ...(x === "many" ? { group: "sector:travel" } : x === "side" ? { compare: `fails_today.${search.scenario && search.scenario !== "fails_today" ? readChoice(search.scenario) : "custom"}` } : {}) }, replace: true })}
              className={cn("tap px-3 text-sm font-medium", mode === x ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
            >
              {t(TAB[x])}
            </button>
          ))}
        </div>
      </div>
      {mode === "many" ? (
        <GroupDrill p={p} group={search.group ?? ""} scenario={readChoice(search.scenario)} own={search.with} onChange={set} />
      ) : mode === "side" && v ? (
        <ScenarioCompare p={p} v={v} merchants={ordered} left={readChoice(left)} right={readChoice(right, "custom")} own={search.with} onChange={set} />
      ) : (
        <MerchantDrill />
      )}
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
  const { ordered, v } = pickMerchant(p, search.merchant);
  const scenario = readChoice(search.scenario);
  const set = (patch: Partial<typeof search>) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true, resetScroll: false });
  const custom = useCustomShock(search.with, (x) => set({ with: x }));
  const say = useScenarioText(p.thresholds);
  const { ran, progress, done, run, reset } = useRise();
  const [shown, setShown] = useState<Prevention["kind"] | null>(null);
  const [reserve, setReserve] = useState<number | null>(null);

  // A new merchant or scenario is a new drill.
  useEffect(() => {
    reset();
    setReserve(null);
    setShown(null);
  }, [v?.m.id, scenario, reset]);

  if (!v) {
    return (
      <Panel>
        <Empty>{t("common.noRows")}</Empty>
      </Panel>
    );
  }
  const held = v.exposure.reserveHeld;
  const r = runDrill(v.drill, shockFor(scenario, custom.shock, p.thresholds), reserve ?? undefined, p.thresholds);
  const e = r.exposure;
  const prevents = r.preventions.filter((x) => x.uncoveredAfter <= 0);
  const reduces = r.preventions.filter((x) => x.uncoveredAfter > 0);
  // Northwind's own rule is the band target; when that is already held, only the full amount helps.
  const toPropose = r.preventions.find((x) => x.kind === "band_reserve") ?? r.preventions.find((x) => x.kind === "full_reserve");
  const preventionText = (x: Prevention) =>
    x.kind === "payout_delay" ? t("drill.prevent.payout_delay", { days: f.days(x.days) })
    : x.kind === "limit" ? t("drill.prevent.limit", { amount: f.eur(x.monthlySalesLimit) })
    : t(`drill.prevent.${x.kind}`, { amount: f.eur(x.amount), band: v.band });

  // The same number names a decision in the list, on the wall and in the comparison.
  const numbered = [...prevents, ...reduces].map((x, i) => ({ n: i + 1, x, outcome: preventionOutcome(x, e, v.drill.avgDailyPayout) }));
  const numberOf = (x: Prevention) => numbered.find((y) => y.x === x)?.n;
  const compared = numbered.find((y) => y.x.kind === shown) ?? numbered.find((y) => y.x === toPropose) ?? numbered[0];
  const level = e.ead * progress;
  const shownUncovered = Math.max(0, level - e.reserveHeld);
  const sliderMax = Math.max(Math.ceil((e.ead * 1.2) / 1000) * 1000, held, 1000);
  const report = {
    file: fileName("Floodmark-drill", v.m.name, scenario.replaceAll("_", "-")),
    title: t("drill.share.oneTitle", { name: v.m.name }),
    lines: [`${t(`drill.scenarios.${scenario}`)}. ${say(scenario, custom.shock)}`, `${t(`band.${v.band}`)}${e.reserveHeld !== held ? ` · ${t("drill.share.moved", { held: f.eur(held) })}` : ""}`],
    pictures: [{ caption: t(`drill.scenarios.${scenario}`), exposure: e.ead, reserve: e.reserveHeld }],
    figures: [
      { label: t("drill.uncoveredLoss"), value: f.eur(e.uncovered), strong: e.uncovered > 0 },
      { label: t("drill.exposure"), value: f.eur(e.ead) },
      { label: t("term.reserve"), value: `${f.eur(e.reserveHeld)} (${f.pct(e.coveredShare)})` },
      { label: t("term.expectedLoss"), value: f.eur(e.expectedLoss) },
    ],
    listTitle: t("drill.share.decisions"),
    list: [...prevents, ...reduces].map((x) => `${preventionText(x)}${x.uncoveredAfter > 0 ? ` ${t("drill.preventLeaves", { amount: f.eur(x.uncoveredAfter) })}` : ""}`),
    foot: t("drill.share.foot", { date: f.date(p.today) }),
  };

  return (
    <Shareable report={report} ready={done}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <MerchantSelect merchants={ordered} value={v.m.id} onChange={(id) => set({ merchant: id })} />
        <ScenarioSelect id="drill-scenario" label={t("drill.scenario")} value={scenario} onChange={(c) => set({ scenario: c, ...(c === "custom" && !search.with ? { with: FIRST_CUSTOM } : {}) })} />
        <Button type="button" data-tour="run-drill" onClick={run} className="h-12 px-6 text-base">
          {t(ran ? "drill.rerun" : "drill.run")}
        </Button>
      </div>
      {scenario === "custom" ? <ShockEditor shock={custom.shock} onMove={custom.move} onCommit={custom.commit} /> : null}
      <p className="mt-2 text-sm text-muted-foreground">{say(scenario, custom.shock)}</p>

      <section className="mt-5 border bg-card" aria-label={t("drill.title")}>
        <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="border-b p-4 lg:border-b-0 lg:border-r">
            <DrillPicture exposure={e.ead} level={level} reserve={e.reserveHeld} ran={ran} flowing={ran && !done && shownUncovered > 0} marks={done ? numbered.map((y) => ({ n: y.n, value: y.x.kind === "limit" ? y.outcome.exposure : y.outcome.reserve })) : []} />
            {done && numbered.length > 0 ? <p className="mt-2 text-xs text-muted-foreground">{t("drill.marksHint")}</p> : null}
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

      {done && compared ? (
        <Panel className="mt-6" title={t("drill.compare.title")} hint={t("drill.compare.hint")}>
          <div role="group" aria-label={t("drill.compare.title")} className="flex flex-wrap gap-2 border-b px-4 py-3">
            {numbered.map((y) => (
              <button
                key={y.x.kind}
                type="button"
                aria-pressed={y === compared}
                onClick={() => setShown(y.x.kind)}
                className={cn("tap border px-3 text-left text-sm font-medium", y === compared ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
              >
                {y.n}. {t(`drill.compare.${y.x.kind}`)}
              </button>
            ))}
          </div>
          <div className="grid divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
            {(
              [
                ["drill.compare.without", e.ead, e.reserveHeld],
                ["drill.compare.with", compared.outcome.exposure, compared.outcome.reserve],
              ] as const
            ).map(([k, exposure, held2]) => {
              const left = Math.max(0, exposure - held2);
              return (
                <div key={k} className="p-4">
                  <h3 className="text-sm font-semibold">{k === "drill.compare.with" ? preventionText(compared.x) : t(k)}</h3>
                  <p className={cn("num mb-3 mt-1 text-2xl font-medium", left > 0 ? "text-act" : "text-safe")}>{f.eur(left)}</p>
                  <DrillPicture exposure={exposure} level={exposure} reserve={held2} max={Math.max(e.ead, e.reserveHeld, compared.outcome.reserve, 1)} ran />
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}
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
                <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                  {prevents.map((x) => (
                    <li key={x.kind} value={numberOf(x)}>{preventionText(x)}</li>
                  ))}
                </ol>
              )}
              {reduces.length > 0 ? (
                <div className="border-t pt-3">
                  <h3 className="text-sm font-semibold">{t("drill.reduceTitle")}</h3>
                  <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm">
                    {reduces.map((x) => (
                      <li key={x.kind} value={numberOf(x)}>
                        {preventionText(x)} <span className="font-medium text-act">{t("drill.preventLeaves", { amount: f.eur(x.uncoveredAfter) })}</span>
                      </li>
                    ))}
                  </ol>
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
    </Shareable>
  );
}
