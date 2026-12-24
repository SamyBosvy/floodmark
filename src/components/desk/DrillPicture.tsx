import { useCallback, useEffect, useId, useRef, useState } from "react";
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
  return { ran, progress: ran ? progress : 0, done: ran && progress >= 1, run, reset };
}

const W = 600;
const H = 300;
const WALL = { x: 372, width: 14 };

/**
 * The exposure is the water on the left, the reserve is the wall, and Northwind is the dry side.
 * Water stands on the right only when it comes over the wall, and only as much as the reserve does not cover.
 * Both sides use the same scale, so the heights can be compared.
 */
export interface WallMark {
  /** The number the decision has in the list next to the picture. */
  n: number;
  /** How high the wall, or how low the water, would stand. */
  value: number;
}

/** Marks closer than this would print on top of each other, so they share one line. */
const MARK_GAP = 22;

export function DrillPicture({ exposure, level, reserve, ran, max: given, marks = [], flowing = false }: { exposure: number; level: number; reserve: number; ran: boolean; max?: number; marks?: WallMark[]; flowing?: boolean }) {
  const { t } = useI18n();
  const f = useFmt();
  const id = useId();
  const over = `url(#${id})`;
  // Two pictures side by side share one scale.
  const max = (given ?? Math.max(exposure, reserve, 1)) * 1.18;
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
  const lines: Array<{ y: number; n: number[] }> = [];
  for (const m of [...marks].sort((a, b) => b.value - a.value)) {
    const at = Math.max(12, y(m.value));
    const near = lines.find((l) => Math.abs(l.y - at) < MARK_GAP);
    if (near) near.n.push(m.n);
    else lines.push({ y: at, n: [m.n] });
  }
  // The label sits on the pool's surface, or just under it when a numbered line needs that place.
  const surface = y(spilled);
  const busy = lines.some((l) => l.y > surface - 38 && l.y < surface + 4) && H - surface > 34;
  return (
    <svg data-picture="" viewBox={`0 0 ${W} ${H + 28}`} className="mx-auto h-auto max-h-[25rem] w-full" role="img" aria-label={t("drill.chartLabel", { exposure: f.eur(ran ? exposure : 0), reserve: f.eur(reserve), uncovered: f.eur(ran ? Math.max(0, exposure - reserve) : 0) })}>
      <defs>
        <pattern id={id} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" className="fill-uncovered" />
          <rect width="3" height="14" className="fill-act" opacity="0.45" />
          {/* While the water rises, what is not covered runs over the wall. */}
          {flowing ? <animateTransform attributeName="patternTransform" type="translate" additive="sum" from="0 0" to="14 0" dur="0.5s" repeatCount="indefinite" /> : null}
        </pattern>
      </defs>
      <rect width={WALL.x} height={H} className="fill-muted" />
      {/* Held back by the wall, then the part that rises above it. */}
      <rect y={y(Math.min(level, reserve))} width={WALL.x} height={H - y(Math.min(level, reserve))} className="fill-water" />
      {spilled > 0 ? (
        <>
          <rect data-part="over" y={y(level)} width={WALL.x} height={y(reserve) - y(level)} fill={over} />
          <path data-part="spill" d={`M ${WALL.x} ${y(level)} H ${dry} Q ${dry + 26} ${y(level)} ${dry + 30} ${H} H ${dry} V ${wallTop} H ${WALL.x} Z`} fill={over} />
          <rect data-part="pool" x={dry} y={y(spilled)} width={W - dry} height={H - y(spilled)} fill={over} />
        </>
      ) : null}
      <rect data-part="wall" x={WALL.x} y={wallTop} width={WALL.width} height={H - wallTop} className="fill-foreground" />
      {lines.map((l) => {
        const text = [...l.n].sort((a, b) => a - b).join(" · ");
        const w = 14 + text.length * 9;
        return (
          <g key={l.y} data-part="mark">
            <line x1={WALL.x - 26} x2={dry + 8} y1={l.y} y2={l.y} className="stroke-foreground" strokeWidth="2" strokeDasharray="5 3" />
            <rect x={dry + 8} y={l.y - 11} width={w} height="22" className="fill-foreground" />
            <text x={dry + 8 + w / 2} y={l.y + 5.5} textAnchor="middle" className="fill-background font-mono text-[15px] font-medium">
              {text}
            </text>
          </g>
        );
      })}
      <line x1="0" x2={W} y1={H} y2={H} className="stroke-foreground" strokeWidth="2" />
      {ran ? <line x1="0" x2={WALL.x} y1={y(level)} y2={y(level)} className="stroke-foreground" strokeWidth="2" /> : null}
      {label(WALL.x - 8, reserveText, `${t("drill.reserveWall")} ${f.eur(reserve)}`, "end")}
      {ran ? label(8, levelText, `${t("drill.highWater")} ${f.eur(level)}`, "start", true) : null}
      {spilled > 0 ? label(W - 8, busy ? surface + 22 : Math.max(17, surface - 9), `${t("term.uncovered")} ${f.eur(spilled)}`, "end", true) : null}
      <text x="4" y={H + 20} className="fill-muted-foreground text-[16px]">{t("drill.sideExposure")}</text>
      <text x={W - 4} y={H + 20} textAnchor="end" className="fill-muted-foreground text-[16px]">{t("drill.sideNorthwind")}</text>
    </svg>
  );
}
