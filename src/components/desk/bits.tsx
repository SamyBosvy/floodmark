import type { ReactNode } from "react";
import { ExternalLink, Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type TKey } from "@/i18n";
import type { Band, Explained, Level, Term } from "@/lib/risk";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-7 shrink-0", className)} aria-hidden="true">
      <rect width="64" height="64" className="fill-primary" />
      <rect x="14" y="30" width="36" height="22" className="fill-water" />
      <rect x="14" y="12" width="4" height="40" className="fill-primary-foreground" />
      <rect x="46" y="12" width="4" height="40" className="fill-primary-foreground" />
      <rect x="8" y="28" width="48" height="3" className="fill-primary-foreground" />
    </svg>
  );
}

export function PageHeader({ title, lead, actions }: { title: string; lead?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {lead ? <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{lead}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function Panel({ title, hint, actions, children, className }: { title?: string; hint?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("@container min-w-0 border bg-card", className)}>
      {title ? (
        <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title}</h2>
            {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const LEVEL_CLASS: Record<Level, string> = {
  safe: "border-safe text-safe bg-safe-soft",
  watch: "border-watch text-watch bg-watch-soft",
  act: "border-act text-act bg-act-soft",
};
/** A status always carries its word; colour only supports it. */
export function Tag({ level, children, className }: { level?: Level | "neutral"; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap border px-1.5 py-0.5 text-xs font-medium", !level || level === "neutral" ? "border-border bg-muted text-foreground" : LEVEL_CLASS[level], className)}>
      {children}
    </span>
  );
}
export function LevelTag({ level }: { level: Level }) {
  const { t } = useI18n();
  return <Tag level={level}>{t(`level.${level}`)}</Tag>;
}
const BAND_LEVEL: Record<Band, Level | "neutral"> = { A: "safe", B: "safe", C: "neutral", D: "watch", E: "act" };
export function BandTag({ band }: { band: Band }) {
  const { t } = useI18n();
  return <Tag level={BAND_LEVEL[band]}>{t(`band.${band}`)}</Tag>;
}

/** The band as the first thing read on a merchant's page. */
export function BandBadge({ band }: { band: Band }) {
  const { t } = useI18n();
  const level = BAND_LEVEL[band];
  return (
    <span className={cn("flex size-16 shrink-0 flex-col items-center justify-center border-2 sm:size-20", level === "neutral" ? "border-border bg-muted" : LEVEL_CLASS[level])}>
      <span className="text-xs font-medium">{t("band.short")}</span>
      <span className="text-3xl font-semibold leading-none sm:text-4xl">{band}</span>
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

/** An address whose record does not exist: say so, and lead back to the list. */
export function Missing({ children, back }: { children: ReactNode; back: ReactNode }) {
  return (
    <section className="border bg-card px-4 py-10 text-center">
      <h1 className="text-lg font-semibold">{children}</h1>
      <p className="mt-3 text-sm [&_a]:underline [&_a]:underline-offset-4">{back}</p>
    </section>
  );
}

const block = "animate-pulse bg-muted";
/** The outline of a desk screen while its data loads. The words are for screen readers. */
export function PageLoading() {
  const { t } = useI18n();
  return (
    <div role="status">
      <span className="sr-only">{t("common.loading")}</span>
      <div aria-hidden="true">
        <div className={cn(block, "h-8 w-48")} />
        <div className={cn(block, "mt-3 h-4 w-full max-w-md")} />
        <div className="mt-6 grid grid-cols-2 border bg-card lg:grid-cols-4">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="space-y-3 px-4 py-5">
              <div className={cn(block, "h-3 w-20")} />
              <div className={cn(block, "h-7 w-28 max-w-full")} />
            </div>
          ))}
        </div>
        <div className="mt-6 divide-y border bg-card">
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <div key={k} className="flex items-center justify-between gap-6 px-4 py-4">
              <div className={cn(block, "h-4 w-2/5")} />
              <div className={cn(block, "h-4 w-20")} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Shown from the first paint, before the app has started: the desk's frame, so the page is never blank. */
export function DeskLoading() {
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-56 shrink-0 border-r bg-card md:block" aria-hidden="true">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <Logo />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="h-14 border-b bg-card" aria-hidden="true" />
        <div className="mx-auto w-full max-w-[104rem] px-4 pt-6 md:px-8">
          <PageLoading />
        </div>
      </div>
    </div>
  );
}

export function useTerm() {
  const f = useFmt();
  return (x: Term) => (x.kind === "eur" ? f.eur(x.v) : x.kind === "pct" ? f.pct(x.v, x.v !== 0 && Math.abs(x.v) < 0.1 ? 1 : 0) : x.kind === "days" ? f.days(Math.round(x.v)) : x.kind === "bps" ? f.num(x.v, 1) : f.num(x.v));
}

const OP: Record<Explained["op"], string> = { x: "×", "+": "+", "/": "÷", "-": "−" };

/** A formula in words with this merchant's own numbers filled in. Works on touch as well as hover. */
export function FormulaTip({ explained, formulaKey, vars, label, children }: { explained?: Explained; formulaKey?: TKey; vars?: Record<string, string | number>; label: string; children?: ReactNode }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const term = useTerm();
  const text = explained ? td(explained.formula, vars) : formulaKey ? t(formulaKey, vars) : "";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${t("common.how")}${f.colon}${label}`} className="inline-flex size-6 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground">
          <Info className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm" align="start">
        <p className="font-medium">{label}</p>
        <p className="mt-1 text-muted-foreground">{text}</p>
        {explained ? (
          <>
            <p className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("formula.withNumbers")}</p>
            <p className="num mt-1 text-sm">
              {explained.terms.map((x) => term(x)).join(` ${OP[explained.op]} `)} = {term(explained.result)}
            </p>
          </>
        ) : null}
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** A headline figure. Its size follows the width of its own box, so an amount is never cut off. */
export function Stat({ label, value, sub, tip, emphasis }: { label: string; value: string; sub?: string; tip?: ReactNode; emphasis?: boolean }) {
  return (
    <div className="@container min-w-0 px-4 py-4">
      <div className="flex min-h-8 items-center gap-1 text-xs font-medium uppercase text-muted-foreground lg:min-h-6">
        <span>{label}</span>
        {tip}
      </div>
      <p className={cn("num mt-1 whitespace-nowrap text-[clamp(1rem,14.5cqi,1.875rem)] font-medium leading-tight", emphasis && "text-act")}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/**
 * The high-water motif on a bar: the bar is the exposure, a thin line runs along it as far as the
 * reserve reaches, and everything past the end of the line is uncovered.
 */
export function ExposureBar({ exposure, reserve, max, target }: { exposure: number; reserve: number; max: number; target?: number }) {
  const w = max > 0 ? Math.min(100, (exposure / max) * 100) : 0;
  const r = max > 0 ? Math.min(100, (Math.min(reserve, exposure) / max) * 100) : 0;
  return (
    <div className="relative h-5 w-full bg-muted" aria-hidden="true">
      <div className="absolute inset-y-0 left-0 bg-water" style={{ width: `${r}%` }} />
      <div className="uncovered-fill absolute inset-y-0" style={{ left: `${r}%`, width: `${Math.max(0, w - r)}%` }} />
      <div className="absolute left-0 top-0 h-0.5 bg-foreground" style={{ width: `${r}%` }} />
      {reserve > 0 ? <div className="absolute -top-1 bottom-0 w-0.5 bg-foreground" style={{ left: `calc(${r}% - 1px)` }} /> : null}
      {target !== undefined && max > 0 ? <div className="absolute -bottom-2 -top-1 border-l-2 border-dashed border-foreground" style={{ left: `calc(${Math.min(100, (target / max) * 100)}% - 1px)` }} /> : null}
    </div>
  );
}

/** Opens another of Northwind's desks in a new tab. The tooltip says what will be there. */
export function SisterLink({ href, label, children, className }: { href: string; label: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener" title={label} className={cn("inline-flex items-center gap-1 text-xs font-normal text-primary underline underline-offset-4", className)}>
      {children}
      <ExternalLink className="size-3" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </a>
  );
}
