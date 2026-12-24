import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { Portfolio } from "@/lib/desk/portfolio";
import { runGroupDrill, type Band } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { BandTag, ExposureBar, Panel } from "./bits";
import { DrillPicture, useRise } from "./DrillPicture";
import { Shareable, fileName } from "./ShareDrill";
import { FIRST_CUSTOM, ScenarioSelect, ShockEditor, shockFor, useCustomShock, useScenarioText, type Choice } from "./Shock";

const BANDS: Band[] = ["A", "B", "C", "D", "E"];
const SHOWN = 10;

/** The groups that can fail together: a sector, a band, or everyone. Only groups with merchants are offered. */
function useGroups(p: Portfolio) {
  const { t, td } = useI18n();
  const count = (test: (v: Portfolio["active"][number]) => boolean) => p.active.filter(test).length;
  const sectors = [...new Set(p.active.map((v) => v.m.sector))].map((s) => ({ key: `sector:${s}`, name: td(`sector.${s}`), n: count((v) => v.m.sector === s) }));
  sectors.sort((a, b) => a.name.localeCompare(b.name));
  const bands = BANDS.map((b) => ({ key: `band:${b}`, name: t(`band.${b}`), n: count((v) => v.band === b) })).filter((g) => g.n > 0);
  return [{ key: "all", name: t("drill.group.everyone"), n: p.active.length }, ...sectors, ...bands];
}

/** "What if every travel merchant failed at once?": one run over a sector, a band or the whole portfolio. */
export function GroupDrill({ p, group, scenario, own, onChange }: { p: Portfolio; group: string; scenario: Choice; own: string | undefined; onChange: (patch: { group?: string; scenario?: string; with?: string }) => void }) {
  const { t } = useI18n();
  const f = useFmt();
  const groups = useGroups(p);
  const g = groups.find((x) => x.key === group) ?? groups.find((x) => x.key === "sector:travel") ?? groups[0];
  const { ran, progress, run, reset } = useRise();
  const [all, setAll] = useState(false);
  const custom = useCustomShock(own, (x) => onChange({ with: x }));
  const say = useScenarioText(p.thresholds);
  useEffect(() => {
    reset();
    setAll(false);
  }, [g?.key, scenario, reset]);
  if (!g) return null;

  const [kind, value] = g.key.split(":");
  const members = p.active.filter((v) => (kind === "sector" ? v.m.sector === value : kind === "band" ? v.band === value : true));
  const r = runGroupDrill(members.map((v) => ({ id: v.m.id, inputs: v.drill })), shockFor(scenario, custom.shock, p.thresholds), p.thresholds);
  const view = new Map(members.map((v) => [v.m.id, v]));
  const level = r.ead * progress;
  const three = r.rows.slice(0, 3).reduce((s, x) => s + x.uncovered, 0);
  const noReserve = r.rows.filter((x) => x.reserveHeld <= 0 && x.uncovered > 0).length;
  const max = Math.max(...r.rows.map((x) => x.ead), 1);

  const scenarioName = t(scenario === "fails_today" ? "drill.group.failsToday" : `drill.scenarios.${scenario}`);
  const report = {
    file: fileName("Floodmark-drill", g.name, scenario.replaceAll("_", "-")),
    title: t("drill.share.manyTitle", { name: t("drill.group.option", { name: g.name, n: g.n }) }),
    lines: [`${scenarioName}. ${say(scenario, custom.shock)}`, t("drill.group.notPooled")],
    pictures: [{ caption: scenarioName, exposure: r.ead, reserve: r.covered }],
    figures: [
      { label: t("drill.uncoveredLoss"), value: f.eur(r.uncovered), strong: r.uncovered > 0 },
      { label: t("drill.exposure"), value: f.eur(r.ead) },
      { label: t("drill.group.usable"), value: f.eur(r.covered) },
      { label: t("drill.group.atTarget"), value: f.eur(r.uncoveredAtTarget) },
    ],
    table: { head: [t("common.merchant"), t("term.ead"), t("term.reserve"), t("term.uncovered")], rows: r.rows.slice(0, SHOWN).map((x) => [view.get(x.id)?.m.name ?? "", f.eur(x.ead), f.eur(x.reserveHeld), f.eur(x.uncovered)]) },
    foot: `${r.rows.length > SHOWN ? `${t("common.showing", { n: SHOWN, total: r.rows.length })}. ` : ""}${t("drill.share.foot", { date: f.date(p.today) })}`,
  };

  return (
    <Shareable report={report} ready={ran && progress >= 1}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="drill-group">{t("drill.group.who")}</Label>
          <Select value={g.key} onValueChange={(x) => onChange({ group: x })}>
            <SelectTrigger id="drill-group" className="tap bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groups.map((x) => (
                <SelectItem key={x.key} value={x.key}>
                  {t("drill.group.option", { name: x.name, n: x.n })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ScenarioSelect id="drill-group-scenario" label={t("drill.scenario")} value={scenario} failsLabel={t("drill.group.failsToday")} onChange={(c) => onChange({ scenario: c, ...(c === "custom" && !own ? { with: FIRST_CUSTOM } : {}) })} />
        <Button type="button" onClick={run} className="h-12 px-6 text-base">
          {t(ran ? "drill.rerun" : "drill.run")}
        </Button>
      </div>
      {scenario === "custom" ? <ShockEditor shock={custom.shock} onMove={custom.move} onCommit={custom.commit} /> : null}
      <p className="mt-2 text-sm text-muted-foreground">
        {say(scenario, custom.shock)} {t("drill.group.notPooled")}
      </p>

      <section className="mt-5 border bg-card" aria-label={t("drill.title")}>
        <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="border-b p-4 lg:border-b-0 lg:border-r">
            <DrillPicture exposure={r.ead} level={level} reserve={r.covered} ran={ran} />
          </div>
          <div className="min-w-0 self-center p-5" aria-live="polite">
            <div className="@container flex flex-col gap-4">
            <p className="text-base font-semibold">{t("drill.group.option", { name: g.name, n: g.n })}</p>
            {ran ? (
              <>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("drill.uncoveredLoss")}</p>
                  <p className={cn("num mt-1 whitespace-nowrap text-[clamp(1.25rem,14cqi,3rem)] font-medium leading-tight", r.uncovered > 0 && "text-act")}>{f.eur(Math.max(0, level - r.covered))}</p>
                </div>
                <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
                  {(
                    [
                      ["drill.exposure", r.ead],
                      ["drill.group.usable", r.covered],
                      ["drill.group.unused", r.unusedReserve],
                      ["drill.group.atTarget", r.uncoveredAtTarget],
                    ] as const
                  ).map(([k, x]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted-foreground">{t(k)}</dt>
                      <dd className="num text-lg font-medium">{f.eur(x)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <p className="text-base text-muted-foreground">{t("drill.notRun")}</p>
            )}
            </div>
          </div>
        </div>
      </section>

      {ran ? (
        <Panel className="mt-6" title={t("drill.group.tableTitle")}>
          <ul className="list-disc space-y-1 border-b px-4 py-3 pl-9 text-sm">
            {r.uncovered > 0 && r.rows.length > 3 ? <li>{t("drill.group.concentration", { share: f.pct(three / r.uncovered) })}</li> : null}
            {noReserve > 0 ? <li>{t("drill.group.noReserve", { n: noReserve })}</li> : null}
            {r.uncoveredAtTarget < r.uncovered ? <li>{t("drill.group.targetHelps", { saved: f.eur(r.uncovered - r.uncoveredAtTarget), left: f.eur(r.uncoveredAtTarget) })}</li> : null}
            {r.waitingCustomers > 0 ? <li>{t("drill.group.customers", { n: f.num(r.waitingCustomers) })}</li> : null}
          </ul>
          <ul className="divide-y">
            {r.rows.slice(0, all ? undefined : SHOWN).map((x) => {
              const v = view.get(x.id);
              return v ? (
                <li key={x.id} className="px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <Link to="/drill" search={{ merchant: x.id, scenario, with: own }} className="font-medium underline-offset-4 hover:underline">
                        {v.m.name}
                      </Link>
                      <BandTag band={v.band} />
                    </span>
                    <span className="num font-medium">{f.eur(x.uncovered)}</span>
                  </div>
                  <div className="mt-2">
                    <ExposureBar exposure={x.ead} reserve={x.reserveHeld} max={max} />
                  </div>
                  <p className="num mt-1 text-xs text-muted-foreground">
                    {t("term.ead")} {f.eur(x.ead)} · {t("term.reserve")} {f.eur(x.reserveHeld)}
                  </p>
                </li>
              ) : null;
            })}
          </ul>
          {r.rows.length > SHOWN ? (
            <button type="button" onClick={() => setAll((x) => !x)} className="tap w-full border-t text-sm font-medium text-primary underline underline-offset-4">
              {all ? t("drill.group.showLess") : t("drill.group.showAll", { n: r.rows.length })}
            </button>
          ) : null}
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("drill.inMemory")}</p>
        </Panel>
      ) : null}
    </Shareable>
  );
}
