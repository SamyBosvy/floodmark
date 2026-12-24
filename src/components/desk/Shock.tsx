import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { SCENARIOS, SHOCK_LIMITS, isShocked, shockFromText, shockOf, shockToText, type Scenario, type Shock, type Thresholds } from "@/lib/risk";

export type Choice = Scenario | "custom";
export const CHOICES: readonly Choice[] = [...SCENARIOS, "custom"];
export const readChoice = (x: string | undefined, other: Choice = "fails_today"): Choice => CHOICES.find((c) => c === x) ?? other;
/** Where the sliders start, so that choosing "Your own" shows something at once. */
export const FIRST_CUSTOM = "20_50_15_5";

/** The custom shock: it lives in the address, and follows the slider while it is being dragged. */
export function useCustomShock(text: string | undefined, save: (text: string) => void) {
  const [draft, setDraft] = useState<Shock | null>(null);
  useEffect(() => setDraft(null), [text]);
  const shock = draft ?? shockFromText(text ?? FIRST_CUSTOM);
  return { shock, move: setDraft, commit: (s: Shock) => save(shockToText(s)) };
}

const signed = (n: number, show: (x: number) => string) => `${n < 0 ? "−" : "+"}${show(Math.abs(n))}`;

/** A scenario in one sentence, with the numbers it uses. */
export function useScenarioText(t0: Thresholds) {
  const { t } = useI18n();
  const f = useFmt();
  return (c: Choice, custom: Shock): string => {
    if (c !== "custom") return t(`drill.scenarioHelp.${c}`, { days: t0.drillDeliveryStopDays, share: f.pct(t0.drillCardTestingShare), pct: f.pct(t0.drillHolidayMultiplier - 1) });
    if (!isShocked(custom)) return t("drill.own.nothing");
    const parts = [
      custom.sales !== 0 ? t("drill.own.saysSales", { x: signed(custom.sales, f.pct) }) : null,
      custom.refunds !== 0 ? t("drill.own.saysRefunds", { x: signed(custom.refunds, f.pct) }) : null,
      custom.slipDays > 0 ? t("drill.own.saysSlip", { days: f.days(custom.slipDays) }) : null,
      custom.fraud > 0 ? t("drill.own.saysFraud", { share: f.pct(custom.fraud) }) : null,
    ].filter((x): x is string => x !== null);
    return `${parts.join(" · ")}.`;
  };
}
export const shockFor = (c: Choice, custom: Shock, t: Thresholds): Shock => (c === "custom" ? custom : shockOf(c, t));

export function ScenarioSelect({ id, label, value, onChange, failsLabel }: { id: string; label: string; value: Choice; onChange: (c: Choice) => void; failsLabel?: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={(x) => onChange(readChoice(x))}>
        <SelectTrigger id={id} className="tap bg-card">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CHOICES.map((c) => (
            <SelectItem key={c} value={c}>
              {c === "fails_today" && failsLabel ? failsLabel : t(`drill.scenarios.${c}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Four sliders that make up a scenario of one's own. */
export function ShockEditor({ shock, onMove, onCommit }: { shock: Shock; onMove: (s: Shock) => void; onCommit: (s: Shock) => void }) {
  const { t } = useI18n();
  const f = useFmt();
  const rows = [
    ["sales", signed(shock.sales, f.pct)],
    ["refunds", signed(shock.refunds, f.pct)],
    ["slipDays", f.days(shock.slipDays)],
    ["fraud", f.pct(shock.fraud)],
  ] as const;
  return (
    <fieldset className="mt-4 grid gap-x-8 gap-y-2 border bg-card px-4 py-3 md:grid-cols-2 xl:grid-cols-4">
      <legend className="sr-only">{t("drill.scenarios.custom")}</legend>
      {rows.map(([k, text]) => {
        const { min, max, step } = SHOCK_LIMITS[k];
        const scale = k === "slipDays" ? 1 : 100;
        const next = (x: number[]): Shock => ({ ...shock, [k]: (x[0] ?? 0) / scale });
        return (
          <div key={k}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>{t(`drill.own.${k}`)}</span>
              <span className="num font-medium">{shock[k] === 0 ? t("drill.own.same") : text}</span>
            </div>
            <Slider min={min} max={max} step={step} value={[Math.round(shock[k] * scale)]} onValueChange={(x) => onMove(next(x))} onValueCommit={(x) => onCommit(next(x))} aria-label={t(`drill.own.${k}`)} className="py-3" />
          </div>
        );
      })}
    </fieldset>
  );
}
