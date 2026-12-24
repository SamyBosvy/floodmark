import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { BandTag, Empty, PageHeader, Panel } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { SCENARIOS, runDrill, type Prevention, type Scenario } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/drill")({
  validateSearch: z.object({ merchant: z.string().optional(), scenario: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.drill.title} · ${en.app.name}` }, { name: "description", content: en.drill.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: DrillPage,
});

const W = 600;
const H = 300;
const WALL = { x: 372, width: 14 };

/**
 * The exposure is the water on the left, the reserve is the wall, and Northwind is the dry side.
 * Water stands on the right only when it comes over the wall, and only as much as the reserve does not cover.
 * Both sides use the same scale, so the heights can be compared.
 */
function DrillPicture({ exposure, level, reserve, ran }: { exposure: number; level: number; reserve: number; ran: boolean }) {
  const { t } = useI18n();
  const f = useFmt();
  const max = Math.max(exposure, reserve, 1) * 1.18;
  const y = (value: number) => H - (value / max) * H;
  const spilled = Math.max(0, level - reserve);
  const dry = WALL.x + WALL.width;
  const wallTop = Math.min(H - 4, y(reserve));
  const levelText = Math.max(18, y(level) - 9);
  // Under the wall's top when the high-water label is in the way above it.
  const reserveText = ran && Math.abs(levelText - (wallTop - 9)) < 24 ? Math.min(H - 8, wallTop + 20) : Math.max(17, wallTop - 9);
  const label = (x: number, at: number, text: string, anchor: "start" | "end", strong = false) => (
    <text x={x} y={at} textAnchor={anchor} strokeWidth="6" strokeLinejoin="round" paintOrder="stroke" className={cn("fill-foreground stroke-card font-mono text-[17px]", strong && "font-medium")}>
      {text}
    </text>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H + 28}`} className="h-auto w-full" role="img" aria-label={t("drill.chartLabel", { exposure: f.eur(ran ? exposure : 0), reserve: f.eur(reserve), uncovered: f.eur(ran ? Math.max(0, exposure - reserve) : 0) })}>
      <defs>
        <pattern id="over" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" className="fill-uncovered" />
          <rect width="3" height="14" className="fill-act" opacity="0.45" />
        </pattern>
      </defs>
      <rect width={WALL.x} height={H} className="fill-muted" />
      {/* Held back by the wall, then the part that rises above it. */}
      <rect y={y(Math.min(level, reserve))} width={WALL.x} height={H - y(Math.min(level, reserve))} className="fill-water" />
      {spilled > 0 ? (
        <>
          <rect data-part="over" y={y(level)} width={WALL.x} height={y(reserve) - y(level)} fill="url(#over)" />
          <path data-part="spill" d={`M ${WALL.x} ${y(level)} H ${dry} Q ${dry + 26} ${y(level)} ${dry + 30} ${H} H ${dry} V ${wallTop} H ${WALL.x} Z`} fill="url(#over)" />
          <rect data-part="pool" x={dry} y={y(spilled)} width={W - dry} height={H - y(spilled)} fill="url(#over)" />
        </>
      ) : null}
      <rect data-part="wall" x={WALL.x} y={wallTop} width={WALL.width} height={H - wallTop} className="fill-foreground" />
      <line x1="0" x2={W} y1={H} y2={H} className="stroke-foreground" strokeWidth="2" />
      {ran ? <line x1="0" x2={WALL.x} y1={y(level)} y2={y(level)} className="stroke-foreground" strokeWidth="2" /> : null}
      {label(WALL.x - 8, reserveText, `${t("drill.reserveWall")} ${f.eur(reserve)}`, "end")}
      {ran ? label(8, levelText, `${t("drill.highWater")} ${f.eur(level)}`, "start", true) : null}
      {spilled > 0 ? label(W - 8, Math.max(17, y(spilled) - 9), `${t("term.uncovered")} ${f.eur(spilled)}`, "end", true) : null}
      <text x="4" y={H + 20} className="fill-muted-foreground text-[16px]">{t("drill.sideExposure")}</text>
      <text x={W - 4} y={H + 20} textAnchor="end" className="fill-muted-foreground text-[16px]">{t("drill.sideNorthwind")}</text>
    </svg>
  );
}

function DrillPage() {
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
  const [ran, setRan] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reserve, setReserve] = useState<number | null>(null);
  const frame = useRef<number | null>(null);

  // A new merchant or scenario is a new drill.
  useEffect(() => {
    setRan(false);
    setProgress(0);
    setReserve(null);
    if (frame.current) cancelAnimationFrame(frame.current);
  }, [v?.m.id, scenario]);
  useEffect(() => () => void (frame.current && cancelAnimationFrame(frame.current)), []);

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

  const run = () => {
    setRan(true);
    if (frame.current) cancelAnimationFrame(frame.current);
    // Reduced motion: show the final state directly.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setProgress(1);
    const start = performance.now();
    const tick = (now: number) => {
      const x = Math.min(1, (now - start) / 1400);
      setProgress(1 - Math.pow(1 - x, 3));
      if (x < 1) frame.current = requestAnimationFrame(tick);
    };
    setProgress(0);
    frame.current = requestAnimationFrame(tick);
  };

  const level = e.ead * (ran ? progress : 0);
  const shownUncovered = Math.max(0, level - e.reserveHeld);
  const sliderMax = Math.max(Math.ceil((e.ead * 1.2) / 1000) * 1000, held, 1000);
  const set = (patch: { merchant?: string; scenario?: string }) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  return (
    <>
      <PageHeader title={t("drill.title")} lead={t("drill.lead")} />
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
