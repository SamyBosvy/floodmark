import { useState } from "react";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export interface Reading {
  date: string;
  value: number;
}

/** Points of a line in a 100 × 100 box that starts at zero, so heights can be compared. */
function line(values: number[], max: number): string {
  const step = values.length > 1 ? 100 / (values.length - 1) : 0;
  return values.map((v, i) => `${(i * step).toFixed(2)},${(100 - (max > 0 ? (v / max) * 100 : 0)).toFixed(2)}`).join(" ");
}

/**
 * One measure over time. Pointing at the chart, dragging on it or using the arrow keys reads any week;
 * otherwise the figure shown is today's.
 */
export function TrendChart({ title, points, format, note, top }: { title: string; points: Reading[]; format: (v: number) => string; note?: string | undefined; /** The value at the top of the chart, to draw two charts on one scale. */ top?: number }) {
  const { t } = useI18n();
  const f = useFmt();
  const [at, setAt] = useState<number | null>(null);
  const last = points.length - 1;
  if (last < 1) return null;
  const i = Math.min(at ?? last, last);
  const now = points[i] as Reading;
  const first = points[0] as Reading;
  const highest = Math.max(...points.map((p) => p.value));
  const max = Math.max(top ?? 0, highest);
  const path = line(points.map((p) => p.value), max);
  const when = i === last ? t("common.today") : f.date(now.date);
  return (
    <figure className="min-w-0 px-4 py-4">
      <figcaption className="text-xs font-medium text-muted-foreground">{title}</figcaption>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="num text-xl font-medium">{format(now.value)}</span>
        <span className="text-xs text-muted-foreground">{when}</span>
      </p>
      <div className="relative mt-3 h-24 touch-pan-y" onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        if (box.width > 0) setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last))));
      }} onPointerLeave={() => setAt(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <line x1="0" x2="100" y1="0" y2="0" className="stroke-border" vectorEffect="non-scaling-stroke" />
          <polygon points={`0,100 ${path} 100,100`} className="fill-water" opacity="0.14" />
          <polyline points={path} fill="none" className="stroke-water" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2="100" y1="100" y2="100" className="stroke-muted-foreground" vectorEffect="non-scaling-stroke" />
          {at !== null ? <line x1={(i / last) * 100} x2={(i / last) * 100} y1="0" y2="100" className="stroke-foreground" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-water ring-2 ring-card" style={{ left: `${(i / last) * 100}%`, top: `${100 - (max > 0 ? (now.value / max) * 100 : 0)}%` }} aria-hidden="true" />
        <input
          type="range"
          min={0}
          max={last}
          value={i}
          onChange={(e) => setAt(Number(e.target.value))}
          onBlur={() => setAt(null)}
          aria-label={title}
          aria-valuetext={`${f.date(now.date)}${f.colon}${format(now.value)}`}
          className="peer absolute inset-0 size-full cursor-crosshair opacity-0"
        />
        <span className="pointer-events-none absolute -inset-1 hidden outline outline-2 outline-ring peer-focus-visible:block" aria-hidden="true" />
      </div>
      <p className="num mt-1.5 flex justify-between gap-2 text-xs text-muted-foreground">
        <span>{f.date(first.date)}</span>
        <span>{t("trend.highest", { value: format(highest) })}</span>
      </p>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </figure>
  );
}

/** A trend small enough for a table row. The row's own figures carry the numbers. */
export function Spark({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(...values, 0);
  return (
    <svg viewBox="0 -4 100 108" preserveAspectRatio="none" className={cn("h-6 w-24", className)} aria-hidden="true">
      <polyline points={line(values, max)} fill="none" className="stroke-water" strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
