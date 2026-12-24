import { useCallback, useEffect, useRef, useState } from "react";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/** The water rising: 0 before the run, 1 at the high-water line. With reduced motion it goes straight there. */
export function useRise() {
  const [ran, setRan] = useState(false);
  const [progress, setProgress] = useState(0);
  const frame = useRef<number | null>(null);
  const stop = () => {
    if (frame.current) cancelAnimationFrame(frame.current);
  };
  const reset = useCallback(() => {
    stop();
    setRan(false);
    setProgress(0);
  }, []);
  const run = useCallback(() => {
    stop();
    setRan(true);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setProgress(1);
    const start = performance.now();
    const tick = (now: number) => {
      const x = Math.max(0, Math.min(1, (now - start) / 1400));
      setProgress(1 - Math.pow(1 - x, 3));
      if (x < 1) frame.current = requestAnimationFrame(tick);
    };
    setProgress(0);
    frame.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => stop, []);
  return { ran, progress: ran ? progress : 0, run, reset };
}

const W = 600;
const H = 300;
const WALL = { x: 372, width: 14 };

/**
 * The exposure is the water on the left, the reserve is the wall, and Northwind is the dry side.
 * Water stands on the right only when it comes over the wall, and only as much as the reserve does not cover.
 * Both sides use the same scale, so the heights can be compared.
 */
export function DrillPicture({ exposure, level, reserve, ran }: { exposure: number; level: number; reserve: number; ran: boolean }) {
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
