import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { MerchantView, Portfolio } from "@/lib/desk/portfolio";
import { runDrill } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { BandTag, ExposureBar, Panel } from "./bits";
import { DrillPicture } from "./DrillPicture";
import { MerchantSelect } from "./MerchantSelect";
import { Shareable, fileName } from "./ShareDrill";
import { CHOICES, ScenarioSelect, ShockEditor, shockFor, useCustomShock, useScenarioText, type Choice } from "./Shock";

interface Patch {
  merchant?: string;
  compare?: string;
  with?: string;
}

/** One merchant under two scenarios side by side, then under all of them. */
export function ScenarioCompare({ p, v, merchants, left, right, own, onChange }: { p: Portfolio; v: MerchantView; merchants: MerchantView[]; left: Choice; right: Choice; own: string | undefined; onChange: (patch: Patch) => void }) {
  const { t } = useI18n();
  const f = useFmt();
  const say = useScenarioText(p.thresholds);
  const custom = useCustomShock(own, (x) => onChange({ with: x }));
  const all = CHOICES.map((c) => ({ c, r: runDrill(v.drill, shockFor(c, custom.shock, p.thresholds), undefined, p.thresholds) }));
  const of = (c: Choice) => all.find((x) => x.c === c)!.r.exposure;
  const [a, b] = [of(left), of(right)];
  const max = Math.max(1, ...all.map((x) => Math.max(x.r.exposure.ead, x.r.exposure.reserveHeld)));
  const pair = Math.max(1, a.ead, b.ead, a.reserveHeld);
  const gap = b.uncovered - a.uncovered;
  const name = (c: Choice) => t(`drill.scenarios.${c}`);
  const verdict = Math.round(gap) === 0 ? t("drill.side.same", { amount: f.eur(a.uncovered) }) : t(gap > 0 ? "drill.side.worse" : "drill.side.better", { scenario: name(right), amount: f.eur(Math.abs(gap)), other: name(left) });
  const pick = (x: Choice, y: Choice) => onChange({ compare: `${x}.${y}` });
  const head = [t("drill.scenario"), t("drill.exposure"), t("term.uncovered"), t("term.expectedLoss"), t("term.targetReserve")];
  const cells = (c: Choice) => {
    const e = of(c);
    return [f.eur(e.ead), f.eur(e.uncovered), f.eur(e.expectedLoss), f.eur(e.targetReserve)];
  };
  const report = {
    file: fileName("Floodmark-drill", v.m.name, "scenarios"),
    title: t("drill.share.compareTitle", { name: v.m.name }),
    lines: [`${t("drill.scenarios.custom")}${f.colon}${say("custom", custom.shock)}`, `${t(`band.${v.band}`)} · ${t("term.reserve")} ${f.eur(v.exposure.reserveHeld)}`],
    pictures: [
      { caption: name(left), exposure: a.ead, reserve: a.reserveHeld },
      { caption: name(right), exposure: b.ead, reserve: b.reserveHeld },
    ],
    figures: [
      { label: `${t("term.uncovered")}, ${name(left)}`, value: f.eur(a.uncovered) },
      { label: `${t("term.uncovered")}, ${name(right)}`, value: f.eur(b.uncovered) },
      { label: t("drill.side.difference"), value: `${gap < 0 ? "−" : gap > 0 ? "+" : ""}${f.eur(Math.abs(gap))}`, strong: true },
    ],
    table: { head, rows: CHOICES.map((c) => [name(c), ...cells(c)]) },
    foot: t("drill.share.foot", { date: f.date(p.today) }),
  };
  return (
    <Shareable report={report} ready>
      <div className="grid gap-3 md:grid-cols-3 md:items-end">
        <MerchantSelect merchants={merchants} value={v.m.id} onChange={(id) => onChange({ merchant: id })} />
        <ScenarioSelect id="side-a" label={t("drill.side.first")} value={left} onChange={(c) => pick(c, right)} />
        <ScenarioSelect id="side-b" label={t("drill.side.second")} value={right} onChange={(c) => pick(left, c)} />
      </div>
      <ShockEditor shock={custom.shock} onMove={custom.move} onCommit={custom.commit} />
      <p className="mt-2 text-sm text-muted-foreground">{t("drill.own.hint")}</p>

      <section className="mt-5 border bg-card" aria-label={t("drill.side.tab")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <p className="text-base font-semibold" aria-live="polite">
            {verdict}
          </p>
          <span className="flex items-center gap-2 text-sm">
            {v.m.name} <BandTag band={v.band} />
          </span>
        </div>
        <div className="grid divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          {([[left, a], [right, b]] as const).map(([c, e], i) => (
            <div key={i} className="flex flex-col p-4">
              <h2 className="text-sm font-semibold">{name(c)}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{say(c, custom.shock)}</p>
              <p className={cn("num mb-3 mt-2 text-2xl font-medium", e.uncovered > 0 ? "text-act" : "text-safe")}>{f.eur(e.uncovered)}</p>
              <div className="mt-auto">
                <DrillPicture exposure={e.ead} level={e.ead} reserve={e.reserveHeld} max={pair} ran />
              </div>
            </div>
          ))}
        </div>
      </section>

      <Panel className="mt-6" title={t("drill.side.allTitle")} hint={t("drill.side.allHint")}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">{head[0]}</th>
                <th className="w-[26%] px-4 py-2 font-medium">
                  <span className="sr-only">{t("drill.side.bar")}</span>
                </th>
                {head.slice(1).map((x) => (
                  <th key={x} className="px-4 py-2 text-right font-medium">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {all.map(({ c, r }) => (
                <tr key={c} className={cn((c === left || c === right) && "bg-accent")}>
                  <th scope="row" className="px-4 py-2.5 font-medium">
                    {name(c)}
                  </th>
                  <td className="px-4 py-2.5">
                    <ExposureBar exposure={r.exposure.ead} reserve={r.exposure.reserveHeld} max={max} />
                  </td>
                  {cells(c).map((x, i) => (
                    <td key={i} className={cn("num px-4 py-2.5 text-right", i === 1 && "font-medium")}>
                      {x}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("drill.inMemory")}</p>
      </Panel>
    </Shareable>
  );
}
