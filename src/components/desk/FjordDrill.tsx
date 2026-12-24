import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { portfolioQuery } from "@/lib/desk/queries";
import { DEMO_WORKSPACE_ID } from "@/lib/desk/types";
import { runDrill } from "@/lib/risk";
import { DrillPicture, useRise } from "./DrillPicture";

/**
 * The demo's main case on the sign-in page, on the demo's own data and the same formulas as the desk.
 * Loading it here also means the demo opens with its figures ready. If it cannot load, the page goes without.
 */
export function FjordDrill() {
  const { t } = useI18n();
  const f = useFmt();
  const { data: p, isError } = useQuery(portfolioQuery(DEMO_WORKSPACE_ID));
  const { ran, progress, run } = useRise();
  const [reserve, setReserve] = useState<number | null>(null);
  const v = p?.active.find((x) => x.m.story === "fjord");
  useEffect(() => {
    if (v) run();
  }, [v?.m.id, run]);
  if (isError || (p && !v)) return null;
  if (!p || !v) return <div role="status" aria-label={t("common.loading")} className="aspect-[4/3] w-full animate-pulse bg-muted" />;
  const e = runDrill(v.drill, "fails_today", reserve ?? undefined, p.thresholds).exposure;
  const held = v.exposure.reserveHeld;
  return (
    <figure className="border bg-card p-4">
      <figcaption className="mb-3 text-sm">
        <span className="block font-semibold">{t("auth.drillTitle", { name: v.m.name })}</span>
        <span className="text-muted-foreground">{t("auth.drillBody", { days: Math.round(v.drill.avgDaysToDelivery), exposure: f.eur(e.ead) })}</span>
      </figcaption>
      <DrillPicture exposure={e.ead} level={e.ead * progress} reserve={e.reserveHeld} ran={ran} />
      <div className="mt-3 flex items-center justify-between gap-3">
        <Label htmlFor="fjord-reserve">{t("auth.drillSlider")}</Label>
        <span className="num text-sm font-medium">{f.eur(e.reserveHeld)}</span>
      </div>
      <Slider id="fjord-reserve" min={0} max={Math.ceil((e.ead * 1.2) / 1000) * 1000} step={500} value={[e.reserveHeld]} onValueChange={(x) => setReserve(x[0] ?? held)} aria-label={t("auth.drillSlider")} className="py-3" />
      <p className="text-base font-medium" aria-live="polite">
        {e.uncovered > 0 ? t("auth.drillPays", { amount: f.eur(e.uncovered) }) : t("auth.drillCovered")}
      </p>
    </figure>
  );
}
