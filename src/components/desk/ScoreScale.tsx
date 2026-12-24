import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { Portfolio } from "@/lib/desk/portfolio";
import { BANDS, BAND_RANGES } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { BandTag } from "./bits";

const STEP = 4;
const MAX = 160;

/** Every active merchant on one 0–160 line, in steps of four points, over the bands that the points decide. */
export function ScoreScale({ p }: { p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const scored = p.active.filter((v) => v.score);
  const bins = Array.from({ length: MAX / STEP }, (_, i) => {
    const min = i === 0 ? 0 : i * STEP + 1;
    const max = (i + 1) * STEP;
    return { min, max, rows: scored.filter((v) => (v.score?.total ?? 0) >= min && (v.score?.total ?? 0) <= max) };
  });
  const most = Math.max(1, ...bins.map((b) => b.rows.length));
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? null : bins[open];
  const overridden = scored.filter((v) => v.score?.override_band);
  return (
    <div className="px-4 py-4">
      <div className="flex h-40 items-end gap-px" role="group" aria-label={t("score.scale.title")}>
        {bins.map((b, i) => {
          const label = t("score.scale.bin", { min: b.min, max: b.max, n: b.rows.length });
          return b.rows.length === 0 ? (
            <span key={b.min} className="h-full flex-1" aria-hidden="true" />
          ) : (
            <button key={b.min} type="button" title={label} aria-label={label} aria-pressed={open === i} onClick={() => setOpen(open === i ? null : i)} className="group flex h-full flex-1 items-end">
              <span className={cn("w-full rounded-t-sm bg-water group-hover:bg-foreground", open === i && "bg-foreground")} style={{ height: `${(b.rows.length / most) * 100}%` }} />
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-5 border-t-2 border-foreground">
        {BANDS.map((b, i) => (
          <div key={b} className={cn("pt-2 text-center", i > 0 && "border-l border-dashed border-muted-foreground")}>
            <BandTag band={b} />
            <p className="num mt-1 text-xs text-muted-foreground">
              {BAND_RANGES[b].min}–{BAND_RANGES[b].max}
            </p>
            <p className="num text-sm font-medium">{t("score.scale.count", { n: scored.filter((v) => v.score?.band === b).length })}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 min-h-12 border-t pt-3 text-sm" aria-live="polite">
        {shown ? (
          <>
            <p className="font-medium">{t("score.scale.bin", { min: shown.min, max: shown.max, n: shown.rows.length })}</p>
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {[...shown.rows]
                .sort((a, b) => b.exposure.uncovered - a.exposure.uncovered)
                .map((v) => (
                  <li key={v.m.id}>
                    <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} search={{ tab: "score" }} className="underline underline-offset-4">
                      {v.m.name}
                    </Link>{" "}
                    <span className="num text-xs text-muted-foreground">
                      {v.score?.total} · {f.eur(v.exposure.uncovered)}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p className="text-muted-foreground">{t("score.scale.hint")}</p>
        )}
        {overridden.length > 0 ? <p className="mt-2 text-xs text-muted-foreground">{t("score.scale.overridden", { n: overridden.length })}</p> : null}
      </div>
    </div>
  );
}
