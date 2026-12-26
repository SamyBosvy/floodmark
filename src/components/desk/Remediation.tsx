import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type Locale } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import type { MerchantView, Portfolio } from "@/lib/desk/portfolio";
import { MEASURE_LATEST_DAYS, PLAN_NOTE_MIN, progressOf, startOf, type PlanStepInput, type RemediationPlan } from "@/lib/desk/remediation-log";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DailyRow, DisputeRow } from "@/lib/desk/types";
import { addDays } from "@/lib/format";
import { CAUSE_SHARE, CLEAN_MONTHS, PLAN_LENGTHS, PLAN_SCHEMES, allowedEvents, causesOf, measuresFor, monthFigures, nextMonth, planState, targetOf, type Level, type Measure, type PlanMonth, type PlanProgress, type PlanScheme, type PlanState } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "./bits";

export const STATE_LEVEL: Record<PlanState, Level | "neutral"> = { started: "neutral", on: "safe", behind: "watch", off: "act", solved: "safe" };

/** Which reasons the disputes give, as bars on one scale. */
export function Causes({ list }: { list: ReturnType<typeof causesOf> }) {
  const { t } = useI18n();
  const f = useFmt();
  return (
    <ul className="space-y-3 px-4 py-4">
      {list.map((c) => (
        <li key={c.reason} className="space-y-1 text-sm">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{t(`disputeReason.${c.reason}`)}</span>
            <span className="num text-xs text-muted-foreground">
              {c.count} · {f.pct(c.share)}
            </span>
          </p>
          <div className="h-2.5 bg-muted" aria-hidden="true">
            <div className="h-full bg-water" style={{ width: `${c.share * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

interface Column extends PlanMonth {
  target?: number;
  met?: Record<PlanScheme, boolean>;
  running?: boolean;
}
/** One scheme's ratio, a column a month, with the month's target drawn across it. The table next to it holds the same figures. */
function RatioChart({ scheme, months, line }: { scheme: PlanScheme; months: Column[]; line: number }) {
  const { t } = useI18n();
  const f = useFmt();
  const top = Math.max(line * 1.5, ...months.map((m) => Math.max(m[scheme].ratio, m.target ?? 0))) * 1.12;
  const at = (x: number) => `${(x / top) * 100}%`;
  return (
    <figure className="px-4 py-4">
      <figcaption className="text-sm font-medium">{t(`network.${scheme}`)}</figcaption>
      <div className="relative mt-5 flex h-36 items-end gap-3 border-b border-foreground" aria-hidden="true">
        {months.map((m) => {
          const missed = m.met?.[scheme] === false;
          return (
            <div key={m.month} className="relative h-full min-w-0 flex-1">
              <div className={cn("absolute inset-x-[18%] bottom-0", m.running ? "border-2 border-b-0 border-dashed border-water" : missed ? "bg-act" : "bg-water")} style={{ height: at(m[scheme].ratio) }} />
              <span className="num absolute inset-x-0 text-center text-xs" style={{ bottom: `calc(${at(Math.max(m[scheme].ratio, 0))} + 2px)` }}>
                <span className="bg-card px-0.5">{f.pct(m[scheme].ratio, 1)}</span>
              </span>
              {m.target !== undefined ? <div className="absolute inset-x-0 border-t-2 border-foreground" style={{ bottom: at(m.target) }} /> : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-3 text-center text-xs text-muted-foreground" aria-hidden="true">
        {months.map((m) => (
          <span key={m.month} className="min-w-0 flex-1 truncate">
            {f.monthShort(`${m.month}-01`)}
          </span>
        ))}
      </div>
    </figure>
  );
}

function Charts({ months, line, planned }: { months: Column[]; line: number; planned?: (m: PlanMonth, s: PlanScheme) => number | undefined }) {
  const { t } = useI18n();
  return (
    <>
      <div className="grid @xl:grid-cols-2">
        {PLAN_SCHEMES.map((s) => (
          <RatioChart key={s} scheme={s} line={line} months={months.map((m) => { const target = planned?.(m, s); return target === undefined ? m : { ...m, target }; })} />
        ))}
      </div>
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t(planned ? "plan.legendTargets" : "plan.legend")}</p>
    </>
  );
}

export function PlanForm({ v, p, days, disputes }: { v: MerchantView; p: Portfolio; days: DailyRow[]; disputes: DisputeRow[] }) {
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const startPlan = useDeskFn("startPlan");
  const th = p.thresholds;
  const month = p.today.slice(0, 7);
  const causes = causesOf(disputes, p.today);
  const main = causes.filter((c) => c.share >= CAUSE_SHARE).map((c) => c.reason);
  const history: Column[] = [3, 2, 1, 0].map((back) => ({ ...monthFigures(days, disputes, nextMonth(month, -back)), running: back === 0 }));
  const start = startOf(days, disputes, p.today);
  const [length, setLength] = useState<number>(PLAN_LENGTHS[0]);
  const [chosen, setChosen] = useState<Partial<Record<Measure, string>>>({});
  const [lang, setLang] = useState<Locale>(v.m.country === "FR" || v.m.country === "BE" ? "fr" : "en");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = addDays(p.today, MEASURE_LATEST_DAYS);
  const measures = (Object.entries(chosen) as Array<[Measure, string]>).map(([key, due]) => ({ key, due }));
  const datesOk = measures.every((m) => m.due >= p.today && m.due <= latest);
  const needed = start.visa >= th.nwWatch || start.mastercard >= th.nwWatch;
  const save = async () => {
    setBusy(true);
    await act(() => startPlan({ data: { merchantId: v.m.id, length, causes: main, measures, lang, note } }), { success: t("plan.startedToast") });
    setBusy(false);
  };
  const last = monthFigures(days, disputes, nextMonth(month, -1));
  const group = (title: string, keys: readonly Measure[]) => (
    <fieldset key={title} className="space-y-2">
      <legend className="text-xs font-semibold text-muted-foreground">{title}</legend>
      {keys.map((k) => (
        <div key={k} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1">
          <Checkbox id={`measure-${k}`} className="mt-0.5" checked={k in chosen} onCheckedChange={(on) => setChosen(on ? { ...chosen, [k]: addDays(p.today, 14) } : Object.fromEntries(Object.entries(chosen).filter(([x]) => x !== k)))} />
          <Label htmlFor={`measure-${k}`} className="block font-normal leading-snug">
            {t(`plan.measure.${k}`)}
            <span className="block text-xs text-muted-foreground">{t(`plan.effect.${k}`)}</span>
          </Label>
          {k in chosen ? (
            <div className="col-start-2 flex items-center gap-2">
              <Label htmlFor={`due-${k}`} className="text-xs text-muted-foreground">
                {t("plan.due")}
              </Label>
              <Input id={`due-${k}`} type="date" className="tap w-40" min={p.today} max={latest} value={chosen[k]} onChange={(e) => setChosen({ ...chosen, [k]: e.target.value })} />
            </div>
          ) : null}
        </div>
      ))}
    </fieldset>
  );
  return (
    <div className="space-y-6">
      <Panel title={t("plan.lastMonths")} hint={t("plan.lineHint", { line: f.pct(th.nwWatch, 2) })}>
        <Charts months={history} line={th.nwWatch} />
      </Panel>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <Panel title={t("plan.why")} hint={t("plan.whyHint", { n: causes.reduce((s, c) => s + c.count, 0) })}>
            <Causes list={causes} />
          </Panel>
          <Panel title={t("plan.targets")} hint={t("plan.targetsHint")}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t("plan.month")}</th>
                    {PLAN_SCHEMES.map((s) => (
                      <th key={s} className="px-4 py-2 text-right font-medium">
                        {t(`network.${s}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {Array.from({ length }, (_, i) => i + 1).map((n) => (
                    <tr key={n}>
                      <td className="px-4 py-2">{f.month(`${nextMonth(month, n)}-01`)}</td>
                      {PLAN_SCHEMES.map((s) => {
                        const target = targetOf(start[s], n, length, th);
                        return (
                          <td key={s} className="px-3 py-2 text-right">
                            <span className="num whitespace-nowrap">{t("plan.below", { x: f.pct(target, 2) })}</span>
                            <span className="block text-xs text-muted-foreground">{t("plan.atMost", { n: allowedEvents(target, last[s].payments, th) })}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
        <Panel title={t("plan.formTitle")}>
          <div className="space-y-5 px-4 py-4">
            {main.map((r) => group(t("plan.against", { reason: t(`disputeReason.${r}`) }), measuresFor([r]).slice(0, -3)))}
            {group(t("plan.againstAll"), measuresFor([]))}
            <div className="grid gap-4 @xs:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="plan-length">{t("plan.lengthLabel")}</Label>
                <Select value={String(length)} onValueChange={(x) => setLength(Number(x))}>
                  <SelectTrigger id="plan-length" className="tap">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLAN_LENGTHS.map((x) => (
                      <SelectItem key={x} value={String(x)}>
                        {t("credit.months", { n: x })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="plan-lang">{t("plan.langLabel")}</Label>
                <Select value={lang} onValueChange={(x) => setLang(x as Locale)}>
                  <SelectTrigger id="plan-lang" className="tap">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["en", "fr"] as const).map((x) => (
                      <SelectItem key={x} value={x}>
                        {t(`closure.lang.${x}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-note">{t("plan.note")}</Label>
              <Textarea id="plan-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: PLAN_NOTE_MIN })}</p>
            </div>
            {needed ? null : <p className="text-sm">{t("plan.notNeeded", { line: f.pct(th.nwWatch, 2) })}</p>}
            <Button type="button" className="tap" disabled={busy || !needed || !datesOk || measures.length === 0 || note.trim().length < PLAN_NOTE_MIN} onClick={save}>
              {t("plan.start")}
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function MonthTable({ progress, line }: { progress: PlanProgress[]; line: number }) {
  const { t } = useI18n();
  const f = useFmt();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-y bg-muted text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">{t("plan.month")}</th>
            {PLAN_SCHEMES.map((s) => (
              <th key={s} className="px-4 py-2 text-right font-medium">
                {t(`network.${s}`)}
              </th>
            ))}
            <th className="px-4 py-2 font-medium">{t("common.status")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {progress.map((m) => (
            <tr key={m.month} className="align-top">
              <td className="px-4 py-2">{f.month(`${m.month}-01`)}</td>
              {PLAN_SCHEMES.map((s) => (
                <td key={s} className="px-4 py-2 text-right">
                  <span className={cn("num", !m.met[s] && "font-semibold text-act")}>{f.pct(m[s].ratio, 2)}</span>
                  <span className="block text-xs text-muted-foreground">{t("plan.targetWas", { x: f.pct(m.targets[s], 2), n: m[s].events })}</span>
                </td>
              ))}
              <td className="space-y-1 px-4 py-2">
                <Tag level={m.verdict === "met" ? "safe" : m.verdict === "missed" ? "act" : "neutral"}>{t(`plan.verdict.${m.verdict}`)}</Tag>
                {m.clean && m.verdict !== "running" ? <span className="block text-xs text-muted-foreground">{t(PLAN_SCHEMES.some((s) => m[s].ratio >= line) ? "plan.tooFew" : "plan.cleanMonth")}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `onStay` pins this plan in the address, so that ending it shows the result and not an empty form for the next one. */
export function PlanFile({ plan, v, p, days, disputes, onStay }: { onStay: () => Promise<void>; plan: RemediationPlan; v: MerchantView; p: Portfolio; days: DailyRow[]; disputes: DisputeRow[] }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const step = useDeskFn("stepPlan");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const progress = progressOf(plan, days, disputes, p.today, p.thresholds);
  const { state, clean } = planState(progress);
  const before: Column[] = [2, 1].map((back) => monthFigures(days, disputes, nextMonth(plan.first, -back)));
  const targets = new Map(progress.map((m) => [m.month, m.targets]));
  const run = async (input: Omit<Extract<PlanStepInput, { step: "measure" }>, "planId"> | Omit<Extract<PlanStepInput, { step: "end" }>, "planId">) => {
    setBusy(true);
    if (input.step === "end") await onStay();
    const done = await act(() => step({ data: { planId: plan.id, ...input } as PlanStepInput }), { success: t("closure.recorded") });
    setBusy(false);
    if (done) setReason("");
  };
  const enough = reason.trim().length >= PLAN_NOTE_MIN;
  return (
    <div className="space-y-6">
      <Panel
        title={plan.ended ? t(`plan.outcome.${plan.ended.outcome}`) : t(`plan.stateLong.${state}`)}
        hint={t("plan.startedBy", { name: plan.by, date: f.date(plan.on) })}
        actions={
          <Button asChild variant="outline" size="sm" className="tap">
            <Link to="/plan-letter/$planId" params={{ planId: plan.id }}>
              {t("plan.openLetter")}
            </Link>
          </Button>
        }
      >
        <p className="px-4 pt-3 text-sm">
          {t(plan.ended ? "plan.endedText" : `plan.stateText.${state}`, { clean, all: CLEAN_MONTHS, name: plan.ended?.by ?? "", date: f.date(plan.ended?.on) })} {plan.ended?.reason}
        </p>
        {state === "off" && !plan.ended ? (
          <p className="flex flex-wrap gap-x-5 gap-y-1 px-4 pt-2 text-sm">
            <Link to="/propose" search={{ merchant: v.m.id }} className="font-medium underline underline-offset-4">
              {t("merchant.proposeReserve")}
            </Link>
            <Link to="/closures" search={{ m: v.m.id }} className="font-medium underline underline-offset-4">
              {t("plan.toClosure")}
            </Link>
          </p>
        ) : null}
        <Charts months={[...before, ...progress.map((m) => ({ ...m, running: m.verdict === "running" }))]} line={p.thresholds.nwWatch} planned={(m, s) => targets.get(m.month)?.[s]} />
        {progress.length ? <MonthTable progress={progress} line={p.thresholds.nwWatch} /> : null}
      </Panel>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title={t("plan.agreed")}>
          <ul className="divide-y text-sm">
            {plan.measures.map((m) => {
              const late = !m.done && m.due < p.today && !plan.ended;
              return (
                <li key={m.key} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="flex items-start gap-1.5">
                      {m.done ? <Check className="mt-0.5 size-4 shrink-0 text-safe" aria-hidden="true" /> : null}
                      {t(`plan.measure.${m.key}`)}
                    </span>
                    <span className={cn("block text-xs", late ? "font-medium text-act" : "text-muted-foreground")}>{m.done ? t("plan.doneOn", { date: f.date(m.done.on), name: m.done.by }) : late ? t("plan.lateSince", { date: f.date(m.due) }) : t("plan.dueOn", { date: f.date(m.due) })}</span>
                  </span>
                  {!m.done && !plan.ended && can.disputes ? (
                    <Button type="button" variant="outline" size="sm" className="tap shrink-0" disabled={busy} onClick={() => run({ step: "measure", measure: m.key })}>
                      {t("plan.markDone")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="border-t px-4 py-3 text-sm">{plan.note}</p>
        </Panel>
        {plan.ended ? null : (
          <Panel title={t("plan.endTitle")}>
            <div className="space-y-3 px-4 py-4 text-sm">
              {can.review && plan.byId !== desk.userId ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="plan-end">{t("closure.decisionWhy")}</Label>
                    <Textarea id="plan-end" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
                    <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: PLAN_NOTE_MIN })}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" className="tap" disabled={busy || !enough || state !== "solved"} onClick={() => run({ step: "end", outcome: "solved", reason })}>
                      {t("plan.endSolved")}
                    </Button>
                    <Button type="button" variant="outline" className="tap" disabled={busy || !enough} onClick={() => run({ step: "end", outcome: "failed", reason })}>
                      {t("plan.endFailed")}
                    </Button>
                  </div>
                  {state === "solved" ? null : <p className="text-xs text-muted-foreground">{t("plan.notSolvedYet", { clean, all: CLEAN_MONTHS })}</p>}
                </>
              ) : (
                <p>{t(can.review ? "plan.ownPlan" : "plan.leadEnds")}</p>
              )}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

