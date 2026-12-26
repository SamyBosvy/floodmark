import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Circle, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type Locale } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { CLOSURE_REASON_MIN, closingFigures, matchDue, releasedSoFar, scheduleOf, stageOf, type Closure, type ClosureStep, type Stage } from "@/lib/desk/closure-log";
import type { MerchantView } from "@/lib/desk/portfolio";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DisputeRow } from "@/lib/desk/types";
import { addDays } from "@/lib/format";
import { CLOSURE_RULES, GROUNDS, MATCH_CODES, MATCH_CODE_4, closingGap, closingSchedule, earliestLastDay, isImmediate, lastDispute, releasable, type ClosingDates, type ClosingFigures, type ClosingStep, type Ground } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "./bits";
import { ClosureLetter } from "./ClosureLetter";

/** The dates money goes back and what is kept after each. */
function ReleaseTable({ f: figures, d, done, on }: { f: ClosingFigures; d: ClosingDates; done?: number; on?: string | undefined }) {
  const { t } = useI18n();
  const f = useFmt();
  const steps: ClosingStep[] = closingSchedule(figures, d);
  const th = "px-4 py-2 font-medium";
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs text-muted-foreground">
            <tr>
              <th className={th}>{t("common.date")}</th>
              <th className="py-2 font-medium">{t("closure.after")}</th>
              <th className="py-2 pl-2 text-right font-medium">{t("closure.goesBack")}</th>
              <th className="py-2 pl-2 pr-4 text-right font-medium">{t("closure.kept")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {steps.map((s) => (
              <tr key={s.on} className={cn(on && s.on <= on && "bg-accent")}>
                <td className="num whitespace-nowrap px-4 py-2">{f.date(s.on)}</td>
                <td className="py-2 text-xs text-muted-foreground">{t(s.on === lastDispute(d) ? "closure.step.end" : s.on === d.lastDelivery ? "closure.step.delivery" : s.on === d.lastDay ? "closure.step.lastDay" : "closure.step.half")}</td>
                <td className="num py-2 pl-2 text-right">{f.eur(s.release)}</td>
                <td className="num py-2 pl-2 pr-4 text-right">{f.eur(s.keep)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {done !== undefined ? <p className="border-t px-4 py-2 text-sm">{t("closure.releasedSoFar", { amount: f.eur(done), all: f.eur(figures.reserve) })}</p> : null}
    </>
  );
}

/** Whether this month's Mastercard disputes would meet both parts of MATCH code 4. */
function Code4({ v, disputes, today }: { v: MerchantView; disputes: readonly DisputeRow[]; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  const month = disputes.filter((d) => d.merchant_id === v.m.id && d.network === "mastercard" && d.type === "dispute" && d.opened_on.slice(0, 7) === today.slice(0, 7));
  const value = month.reduce((s, d) => s + d.amount, 0);
  const ratio = v.metrics.mc_payments_last_month > 0 ? month.length / v.metrics.mc_payments_last_month : 0;
  const met = ratio > MATCH_CODE_4.ratio && value >= MATCH_CODE_4.value;
  return <p className={cn("border px-3 py-2 text-xs", met ? "bg-muted" : "border-watch bg-watch-soft")}>{t(met ? "closure.code4Met" : "closure.code4NotMet", { n: month.length, value: f.eur(value), ratio: f.pct(ratio, 1), min: f.pct(MATCH_CODE_4.ratio), usd: f.num(MATCH_CODE_4.value) })}</p>;
}

export function ClosureForm({ v, today, disputes }: { v: MerchantView; today: string; disputes: readonly DisputeRow[] }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const plan = useDeskFn("planClosure");
  const figures = closingFigures(v);
  const wait = Math.ceil(v.inputs.avgDaysToDelivery);
  const [ground, setGround] = useState<Ground>("risk");
  const [lastDay, setLastDay] = useState(earliestLastDay("risk", today));
  const [own, setOwn] = useState<string | null>(null);
  const [match, setMatch] = useState<number | null>(null);
  const [lang, setLang] = useState<Locale>(v.m.country === "FR" || v.m.country === "BE" ? "fr" : "en");
  const [compliance, setCompliance] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const now = isImmediate(ground);
  const first = earliestLastDay(ground, today);
  const lastDelivery = own ?? (lastDay ? addDays(lastDay, figures.futureDelivery > 0 ? wait : 0) : "");
  const datesOk = lastDay !== "" && lastDelivery !== "" && lastDay >= first && lastDay <= addDays(today, 365) && lastDelivery >= lastDay && lastDelivery <= addDays(lastDay, CLOSURE_RULES.latestDeliveryDays);
  const d = { lastDay, lastDelivery };
  const gap = closingGap(figures);
  const choose = (g: Ground) => {
    setGround(g);
    setLastDay(earliestLastDay(g, today));
    setMatch(null);
    setCompliance(false);
  };
  const save = async () => {
    setBusy(true);
    await act(() => plan({ data: { merchantId: v.m.id, ground, ...d, match, lang, reason, compliance } }), { success: t("closure.planned") });
    setBusy(false);
  };
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Panel title={t("closure.planTitle")}>
        <div className="space-y-4 px-4 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="closure-ground">{t("closure.groundLabel")}</Label>
            <Select value={ground} onValueChange={(x) => choose(x as Ground)}>
              <SelectTrigger id="closure-ground" className="tap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUNDS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {t(`closure.ground.${g}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t(now ? "closure.noNotice" : ground === "leaving" ? "closure.anyDay" : "closure.twoMonths")}</p>
          </div>
          <div className="grid items-start gap-4 @xs:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="closure-last">{t("closure.lastDay")}</Label>
              <Input id="closure-last" type="date" className="tap" disabled={now} min={first} max={addDays(today, 365)} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closure-delivery">{t("closure.lastDelivery")}</Label>
              <Input id="closure-delivery" type="date" className="tap" min={lastDay} value={lastDelivery} onChange={(e) => setOwn(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("closure.deliveryHint", { days: f.days(wait) })}</p>
          {datesOk ? null : <p className="text-xs text-act">{t("closure.datesWrong", { date: f.date(first) })}</p>}
          {MATCH_CODES[ground].length ? (
            <div className="space-y-1.5">
              <Label htmlFor="closure-match">{t("closure.matchLabel")}</Label>
              <Select value={match === null ? "none" : String(match)} onValueChange={(x) => setMatch(x === "none" ? null : Number(x))}>
                <SelectTrigger id="closure-match" className="tap">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("closure.matchNone")}</SelectItem>
                  {MATCH_CODES[ground].map((c) => (
                    <SelectItem key={c} value={String(c)}>
                      {c}. {td(`closure.code.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("closure.matchHint")}</p>
              {match === 4 ? <Code4 v={v} disputes={disputes} today={today} /> : null}
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="closure-lang">{t("closure.langLabel")}</Label>
            <Select value={lang} onValueChange={(x) => setLang(x as Locale)}>
              <SelectTrigger id="closure-lang" className="tap w-48">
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
          <div className="space-y-1.5">
            <Label htmlFor="closure-reason">{t("closure.reason")}</Label>
            <Textarea id="closure-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("closure.reasonHint", { n: CLOSURE_REASON_MIN })}</p>
          </div>
          {ground === "fraud" ? (
            <div className="space-y-2 border border-act bg-act-soft px-3 py-2 text-sm">
              <p>{t("closure.fraudWarning")}</p>
              <div className="flex items-start gap-2">
                <Checkbox id="closure-compliance" className="mt-0.5" checked={compliance} onCheckedChange={(x) => setCompliance(x === true)} />
                <Label htmlFor="closure-compliance" className="leading-snug">
                  {t("closure.compliance")}
                </Label>
              </div>
            </div>
          ) : null}
          <Button type="button" className="tap" disabled={busy || !datesOk || reason.trim().length < CLOSURE_REASON_MIN || (ground === "fraud" && !compliance)} onClick={save}>
            {t("closure.send")}
          </Button>
        </div>
      </Panel>
      <div className="space-y-6">
        <Panel title={t("closure.moneyTitle")} hint={t("closure.moneyHint", { amount: f.eur(figures.reserve) })}>
          {datesOk ? <ReleaseTable f={figures} d={d} /> : null}
          {gap > 0 ? (
            <div className="space-y-2 border-t border-act bg-act-soft px-4 py-3 text-sm">
              <p>{t(now ? "closure.gapNow" : "closure.gap", { gap: f.eur(gap) })}</p>
              {now ? null : <Link to="/propose" search={{ merchant: v.m.id, option: "fixed", amount: figures.reserve + gap }} className="font-medium underline underline-offset-4">
                {t("closure.raise", { amount: f.eur(figures.reserve + gap) })}
              </Link>}
            </div>
          ) : null}
        </Panel>
        {datesOk ? (
          <Panel title={t("closure.preview")} hint={t("closure.previewHint")}>
            <div className="px-5 pb-5 text-sm">
              <ClosureLetter c={{ ground, ...d, match, figures, lang }} v={v} letter="notice" on={today} />
            </div>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

const PATH: Stage[] = ["approval", "letter", "notice", "close", "release", "final"];
const PATH_NOW: Stage[] = ["approval", "close", "letter", "release", "final"];

export function ClosureFile({ c, v, today, openDisputes, jump }: { c: Closure; v: MerchantView; today: string; openDisputes: number; jump?: ((on: string) => void) | undefined }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const step = useDeskFn("stepClosure");
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const stage = stageOf(c, v, today, openDisputes);
  const path = isImmediate(c.ground) ? PATH_NOW : PATH;
  const at = stage === "finished" ? path.length : path.indexOf(stage);
  const released = releasedSoFar(c);
  const due = stage === "release" ? releasable(c.figures, c, today, released, openDisputes) : 0;
  const next = scheduleOf(c).find((s) => s.on > today)?.on;
  const match = matchDue(c);
  const enough = reason.trim().length >= CLOSURE_REASON_MIN;
  // The demo's steps lie months apart, so a visitor may turn the calendar forward. The server knows only today.
  const run = async (what: ClosureStep) => {
    setBusy(true);
    const done = await act(() => step({ data: { closureId: c.id, step: what, reason, ...(desk.mode === "demo" ? { on: today } : {}) } }), { success: t("closure.recorded") });
    setBusy(false);
    if (done) {
      setReason("");
      setCancelling(false);
    }
  };
  const button = (what: ClosureStep, variant: "default" | "outline" = "default", ready = true) => (
    <Button type="button" variant={variant} className="tap" disabled={busy || !ready} onClick={() => run(what)}>
      {t(`closure.do.${what}`)}
    </Button>
  );
  const letterLink = (letter: "notice" | "final", on: string) => (
    <Button asChild variant="outline" className="tap">
      <Link to="/closure-letter/$closureId" params={{ closureId: c.id }} search={{ letter, on }}>
        {t("closure.openLetter")}
      </Link>
    </Button>
  );
  const why = (id: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t("closure.decisionWhy")}</Label>
      <Textarea id={id} rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-muted-foreground">{t("closure.reasonHint", { n: CLOSURE_REASON_MIN })}</p>
    </div>
  );
  const forward = jump && ((stage === "notice" && c.lastDay) || (stage === "release" && due === 0 && next)) ? (stage === "notice" ? c.lastDay : next!) : null;

  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <div className="space-y-6">
        <Panel title={t(stage === "stopped" ? "closure.stage.stopped" : stage === "finished" ? "closure.stage.finished" : "closure.next")}>
          <ol>
            {path.map((s, i) => {
              const state = stage === "stopped" ? (s === "approval" ? "done" : "later") : i < at ? "done" : i === at ? "now" : "later";
              const Icon = state === "done" ? Check : state === "now" ? CircleDot : Circle;
              return (
                <li key={s} aria-current={state === "now" ? "step" : undefined} className={cn("grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-2 border-b px-4 py-2 text-sm", state === "now" && "bg-accent font-semibold", state === "later" && "text-muted-foreground")}>
                  <Icon className={cn("mt-0.5 size-4", state === "done" && "text-safe", state === "now" && "text-primary")} aria-hidden="true" />
                  {t(`closure.stage.${s}`)}
                  <span className="num text-xs font-normal text-muted-foreground">{s === "approval" && c.decision ? f.date(c.decision.on) : s === "letter" && c.sent.notice ? f.date(c.sent.notice.on) : s === "close" || s === "notice" ? f.date(c.lastDay) : s === "release" ? f.date(lastDispute(c)) : s === "final" && c.sent.final ? f.date(c.sent.final.on) : ""}</span>
                </li>
              );
            })}
          </ol>
          <div className="space-y-3 px-4 py-4 text-sm">
            {stage === "approval" ? (
              can.review && c.byId !== desk.userId ? (
                <>
                  {why("closure-decide")}
                  <div className="flex flex-wrap gap-2">
                    {button("approve", "default", enough)}
                    {button("return", "outline", enough)}
                  </div>
                </>
              ) : (
                <p>{t(can.review ? "closure.own" : "closure.waitLead")}</p>
              )
            ) : stage === "letter" ? (
              <>
                <p>{t("closure.letterNow")}</p>
                <div className="flex flex-wrap gap-2">
                  {letterLink("notice", today)}
                  {can.propose ? button("notice") : null}
                </div>
              </>
            ) : stage === "notice" ? (
              <p>{t("closure.duringNotice", { date: f.date(c.lastDay) })}</p>
            ) : stage === "close" ? (
              <>
                <p>{t("closure.closeNow")}</p>
                {can.propose ? (
                  <Button asChild className="tap">
                    <Link to="/propose" search={{ merchant: v.m.id, option: "close_account" }}>
                      {t("credit.proposeClose")}
                    </Link>
                  </Button>
                ) : null}
              </>
            ) : stage === "release" ? (
              <>
                {openDisputes > 0 ? <p>{t("closure.openDisputes", { amount: f.eur(openDisputes) })}</p> : null}
                <p className="font-medium">{due > 0 ? t("closure.due", { amount: f.eur(due) }) : next ? t("closure.nextOn", { date: f.date(next) }) : t("closure.waitDisputes")}</p>
                {due > 0 ? can.review ? button("release") : <p>{t("closure.leadReleases")}</p> : null}
              </>
            ) : stage === "final" ? (
              <>
                <p>{t("closure.finalNow")}</p>
                <div className="flex flex-wrap gap-2">
                  {letterLink("final", today)}
                  {can.propose ? button("final") : null}
                </div>
              </>
            ) : stage === "stopped" ? (
              <p>
                {c.cancelled?.reason ?? c.decision?.reason} <span className="text-xs text-muted-foreground">({c.cancelled?.by ?? c.decision?.by})</span>
              </p>
            ) : (
              <p>{t("closure.finishedText")}</p>
            )}
            {match && !c.matched ? (
              <div className="space-y-2 border border-watch bg-watch-soft px-3 py-2">
                <p>{t("closure.matchDue", { code: `${c.match}. ${td(`closure.code.${c.match}`)}`, date: f.date(match) })}</p>
                {can.propose ? button("match", "outline") : null}
              </div>
            ) : null}
            {c.matched ? <p className="text-xs text-muted-foreground">{t("closure.matchDone", { code: c.match ?? "", date: f.date(c.matched.on), name: c.matched.by })}</p> : null}
            {forward ? (
              <Button type="button" variant="outline" className="tap" onClick={() => jump?.(forward)}>
                {t("closure.jump", { date: f.date(forward) })}
              </Button>
            ) : null}
            {can.review && c.decision?.approved && !c.cancelled && v.m.status === "active" ? (
              cancelling ? (
                <div className="space-y-3 border-t pt-3">
                  {why("closure-cancel")}
                  {button("cancel", "outline", enough)}
                </div>
              ) : (
                <button type="button" className="font-medium underline underline-offset-4" onClick={() => setCancelling(true)}>
                  {t("closure.cancelOpen")}
                </button>
              )
            ) : null}
          </div>
        </Panel>
        <Panel title={t("closure.planTitle")} hint={t("closure.plannedBy", { name: c.by, date: f.date(c.on) })}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-4 text-sm">
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">{t("closure.groundLabel")}</dt>
              <dd className="font-medium">{t(`closure.ground.${c.ground}`)}</dd>
              <dd className="mt-1">{c.reason}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("closure.lastDelivery")}</dt>
              <dd className="num">{f.date(c.lastDelivery)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("closure.lastDispute")}</dt>
              <dd className="num">{f.date(lastDispute(c))}</dd>
            </div>
            {c.decision ? (
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">{t(c.decision.approved ? "closure.approvedBy" : "closure.returnedBy", { name: c.decision.by, date: f.date(c.decision.on) })}</dt>
                <dd>{c.decision.reason}</dd>
              </div>
            ) : null}
          </dl>
        </Panel>
      </div>
      <div className="space-y-6">
        <Panel title={t("closure.moneyTitle")} hint={t("closure.moneyHint", { amount: f.eur(c.figures.reserve) })}>
          <ReleaseTable f={c.figures} d={c} done={released} on={v.m.status === "closed" ? today : undefined} />
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("closure.noMoney")}</p>
        </Panel>
        <Panel title={t("closure.letters")} actions={<Tag>{t(`closure.lang.${c.lang}`)}</Tag>}>
          <ul className="divide-y text-sm">
            <LetterRow c={c} letter="notice" on={c.sent.notice?.on ?? today} sent={c.sent.notice?.on} />
            {c.releases.map((r, i) => (
              <LetterRow key={i} c={c} letter="release" n={i} on={r.on} sent={r.on} amount={f.eur(r.amount)} />
            ))}
            {stage === "final" || stage === "finished" ? <LetterRow c={c} letter="final" on={c.sent.final?.on ?? today} sent={c.sent.final?.on} /> : null}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function LetterRow({ c, letter, on, sent, n, amount }: { c: Closure; letter: "notice" | "release" | "final"; on: string; sent: string | undefined; n?: number; amount?: string }) {
  const { t } = useI18n();
  const f = useFmt();
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2">
      <Link to="/closure-letter/$closureId" params={{ closureId: c.id }} search={{ letter, on, ...(n === undefined ? {} : { n }) }} className="font-medium underline underline-offset-4">
        {t(`closure.letterName.${letter}`)}
        {amount ? ` (${amount})` : ""}
      </Link>
      <span className="text-xs text-muted-foreground">{sent ? f.date(sent) : t("closure.notSent")}</span>
    </li>
  );
}
