import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { BandTag, PageHeader, Panel } from "@/components/desk/bits";
import { ScoreScale } from "@/components/desk/ScoreScale";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import { BANDS, BAND_RANGES, KYC_POINTS, SCORE_BINS, SECTOR_POINTS, type KycTier, type Sector } from "@/lib/risk";

export const Route = createFileRoute("/_desk/score")({
  head: () => ({ meta: [{ title: `${en.score.title} · ${en.app.name}` }, { name: "description", content: en.score.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: ScorePage,
});

function ScorePage() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const unit = (u: "months" | "pct" | "ratio" | "days", v: number) => td(`score.unit.${u}`, { v: u === "pct" ? f.pct(v, 2) : f.num(v, u === "ratio" ? 2 : 0) });
  const numeric = Object.keys(SCORE_BINS) as Array<keyof typeof SCORE_BINS>;

  return (
    <>
      <PageHeader title={t("score.title")} lead={t("score.lead")} />
      <Panel title={t("score.scale.title")} hint={t("score.scale.lead")}>
        <ScoreScale p={p} />
      </Panel>
      <Panel className="mt-6" title={t("score.bandsTitle")} hint={t("score.bandsHint")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">{t("score.bandCol.band")}</th>
                <th className="px-4 py-2 text-right font-medium">{t("score.bandCol.range")}</th>
                <th className="px-4 py-2 text-right font-medium">{t("score.bandCol.pd")}</th>
                <th className="px-4 py-2 text-right font-medium">{t("score.bandCol.coverage")}</th>
                <th className="px-4 py-2 text-right font-medium">{t("score.bandCol.merchants")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {BANDS.map((b) => (
                <tr key={b}>
                  <td className="px-4 py-2">
                    <BandTag band={b} />
                  </td>
                  <td className="num px-4 py-2 text-right">
                    {BAND_RANGES[b].min}–{BAND_RANGES[b].max}
                  </td>
                  <td className="num px-4 py-2 text-right">{f.pct(p.thresholds.pd[b], 1)}</td>
                  <td className="num px-4 py-2 text-right">{f.pct(p.thresholds.coverage[b])}</td>
                  <td className="num px-4 py-2 text-right">{p.active.filter((v) => v.band === b).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <h2 className="mb-3 mt-8 text-base font-semibold">{t("score.tableTitle")}</h2>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {numeric.map((id) => {
          const { bins, unit: u } = SCORE_BINS[id];
          return (
            <Panel key={id} title={t(`score.factorName.${id}`)} hint={t(`score.factorHelp.${id}`)}>
              <ul className="divide-y text-sm">
                {bins.map((b, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-1.5">
                    <span>{Number.isFinite(b.below) ? t("score.binBelow", { v: unit(u, b.below) }) : t("score.binFrom", { v: unit(u, bins[i - 1]?.below ?? 0) })}</span>
                    <span className="num font-medium">{b.points}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          );
        })}
        <Panel title={t("score.factorName.sector")} hint={t("score.factorHelp.sector")}>
          <ul className="divide-y text-sm">
            {(Object.entries(SECTOR_POINTS) as Array<[Sector, number]>).map(([s, pts]) => (
              <li key={s} className="flex items-center justify-between gap-3 px-4 py-1.5">
                <span>{t(`sector.${s}`)}</span>
                <span className="num font-medium">{pts}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t("score.factorName.kyc_tier")} hint={`${t("score.factorHelp.kyc_tier")}`}>
          <ul className="divide-y text-sm">
            {(Object.entries(KYC_POINTS) as Array<[KycTier, number]>).map(([k, pts]) => (
              <li key={k} className="flex items-center justify-between gap-3 px-4 py-1.5">
                <span>{t(`kyc.${k}`)}</span>
                <span className="num font-medium">{pts}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
