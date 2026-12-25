import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import type { MerchantView } from "@/lib/desk/portfolio";
import type { Result } from "@/lib/desk/result";
import { SCAM_NOTE_MIN, scamStage, startedLate, type ScamAnswers, type ScamCase, type ScamStage, type StepScamInput } from "@/lib/desk/scam-log";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import { NEW_ONLY, SCAM_CHECKS, SCAM_KINDS, SCAM_RULES, SCAM_TRIGGERS, hoursLeft, isNewMerchant, type ApprovalSignal, type Level, type ScamKind, type ScamTrigger } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { MerchantSelect } from "./MerchantSelect";
import { Panel, Tag } from "./bits";

export const SCAM_STAGE_LEVEL: Record<ScamStage, Level | "neutral"> = { waiting: "act", looking: "watch", decision: "watch", block: "act", stopped: "neutral", cleared: "safe" };

/** The time now, renewed twice a minute, so that a clock on the screen runs. */
export function useNow(): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}
export function useLeft() {
  const { t } = useI18n();
  return (due: string, now: string) => {
    const h = hoursLeft(due, now);
    const minutes = Math.floor(Math.abs(h) * 60);
    return t(h >= 0 ? "scam.left" : "scam.over", { h: Math.floor(minutes / 60), m: minutes % 60 });
  };
}
const leftLevel = (h: number): Level => (h < 0 ? "act" : h < 24 ? "watch" : "safe");

function Clock({ c, now }: { c: ScamCase; now: string }) {
  const { t } = useI18n();
  const f = useFmt();
  const left = useLeft();
  if (c.started) {
    const late = startedLate(c, now);
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Tag level={late ? "act" : "safe"}>{t(late ? "scam.startedLate" : "scam.startedInTime")}</Tag>
        {t("scam.startedBy", { name: c.started.by, at: f.dateTime(c.started.at), h: f.num((Date.parse(c.started.at) - Date.parse(c.metAt)) / 3_600_000) })}
      </p>
    );
  }
  const h = hoursLeft(c.due, now);
  const level = leftLevel(h);
  return (
    <div>
      <p className={cn("num text-3xl font-medium", level === "act" && "text-act")}>{left(c.due, now)}</p>
      <div className="mt-2 h-2.5 bg-muted" aria-hidden="true">
        <div className={cn("h-full", level === "act" ? "bg-act" : level === "watch" ? "bg-watch" : "bg-water")} style={{ width: `${Math.min(100, Math.max(0, 100 - (h / SCAM_RULES.hours) * 100))}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{t("scam.dueAt", { at: f.dateTime(c.due) })}</p>
    </div>
  );
}

/** What Floodmark already knows, so nobody spends the first hour looking it up. */
function Facts({ v, now }: { v: MerchantView; now: string }) {
  const { t } = useI18n();
  const f = useFmt();
  const m = v.metrics;
  const share = (a: number, b: number) => (b > 0 ? f.pct(a / b, 1) : "–");
  const rows: Array<[string, string]> = [
    [t("scam.fact.since"), `${f.date(v.m.onboarded_on)} (${t(isNewMerchant(v.m.onboarded_on, now) ? "scam.fact.isNew" : "scam.fact.isOld")})`],
    [t("scam.fact.sales"), `${f.eur(m.sales_14)} (${f.eur((m.sales_prior_30 / 30) * 14)})`],
    [t("scam.fact.refunds"), share(m.card_refunds_30, m.card_sales_30)],
    [t("scam.fact.disputes"), f.num(m.disputes_30)],
    [t("scam.fact.atRisk"), f.eur(v.exposure.uncovered)],
  ];
  return (
    <Panel title={t("scam.factsTitle")}>
      <dl className="divide-y text-sm">
        {rows.map(([k, x]) => (
          <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="num text-right">{x}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/** `onStay` pins this case in the address: every step moves it in the queue, and the screen must not follow the queue. */
export function ScamFile({ c, v, now, onStay }: { onStay: () => Promise<void>; c: ScamCase; v: MerchantView; now: string }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const step = useDeskFn("stepScam");
  const stage = scamStage(c);
  const [answers, setAnswers] = useState<ScamAnswers>({});
  const [result, setResult] = useState<"" | "scam" | "legit">("");
  const [kind, setKind] = useState<ScamKind | "">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  type Step = StepScamInput extends infer X ? (X extends unknown ? Omit<X, "caseId"> : never) : never;
  const run = async (input: Step) => {
    setBusy(true);
    await onStay();
    const done = await act(() => step({ data: { caseId: c.id, ...input } as StepScamInput }), { success: t("closure.recorded") });
    setBusy(false);
    if (done) setReason("");
  };
  const enough = reason.trim().length >= SCAM_NOTE_MIN;
  const concerns = SCAM_CHECKS.some((k) => answers[k] === "concern");
  const complete = SCAM_CHECKS.every((k) => answers[k]) && enough && (result === "legit" || (result === "scam" && kind !== "" && concerns));
  const why = (label: string) => (
    <div className="space-y-1.5">
      <Label htmlFor="scam-reason">{label}</Label>
      <Textarea id="scam-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: SCAM_NOTE_MIN })}</p>
    </div>
  );
  const answered = c.finding;
  return (
    <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-6">
        <Panel title={t(`scam.stageLong.${stage}`)} hint={t("scam.openedBy", { name: c.opened.by, at: f.dateTime(c.opened.at) })} actions={<Tag level={SCAM_STAGE_LEVEL[stage]}>{t(`scam.stage.${stage}`)}</Tag>}>
          <div className="space-y-4 px-4 py-4">
            <div>
              <p className="font-medium">{t(`scam.trigger.${c.trigger}`)}</p>
              <p className="text-sm text-muted-foreground">
                {t("scam.metAt", { at: f.dateTime(c.metAt) })} {c.note}
              </p>
            </div>
            <Clock c={c} now={now} />
            {stage === "waiting" ? (
              can.propose ? (
                <Button type="button" className="tap" disabled={busy} onClick={() => run({ step: "start" })}>
                  {t("scam.start")}
                </Button>
              ) : (
                <p className="text-sm">{t("scam.riskStarts")}</p>
              )
            ) : null}
            {c.returned && stage === "looking" ? <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">{t("scam.returnedBy", { name: c.returned.by })} {c.returned.reason}</p> : null}
          </div>
        </Panel>

        {/* On a laptop the facts stand between the clock and the questions, on a wide screen beside them. */}
        <div className="2xl:hidden">
          <Facts v={v} now={now} />
        </div>

        {stage === "looking" ? (
          can.propose ? (
            <Panel title={t("scam.checksTitle")} hint={t("scam.checksHint")}>
              <div className="divide-y">
                {SCAM_CHECKS.map((k) => (
                  <fieldset key={k} className="grid gap-x-4 gap-y-2 px-4 py-3 @xl:grid-cols-[minmax(0,1fr)_auto]">
                    <legend className="sr-only">{t(`scam.check.${k}`)}</legend>
                    <div aria-hidden="true">
                      <p className="text-sm font-medium">{t(`scam.check.${k}`)}</p>
                      <p className="text-xs text-muted-foreground">{t(`scam.checkNote.${k}`)}</p>
                    </div>
                    <div className="flex items-center gap-4">
                      {(["ok", "concern"] as const).map((x) => (
                        <label key={x} className="flex min-h-9 cursor-pointer items-center gap-2 whitespace-nowrap text-sm">
                          <input type="radio" name={`check-${k}`} className="size-4 accent-primary" checked={answers[k] === x} onChange={() => setAnswers({ ...answers, [k]: x })} />
                          {t(`scam.answer.${x}`)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                <div className="space-y-4 px-4 py-4">
                  <div className="grid gap-4 @xl:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="scam-result">{t("scam.resultLabel")}</Label>
                      <Select value={result} onValueChange={(x) => setResult(x as "scam" | "legit")}>
                        <SelectTrigger id="scam-result" className="tap">
                          <SelectValue placeholder={t("scam.choose")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="legit">{t("scam.result.legit")}</SelectItem>
                          <SelectItem value="scam">{t("scam.result.scam")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {result === "scam" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="scam-kind">{t("scam.kindLabel")}</Label>
                        <Select value={kind} onValueChange={(x) => setKind(x as ScamKind)}>
                          <SelectTrigger id="scam-kind" className="tap">
                            <SelectValue placeholder={t("scam.choose")} />
                          </SelectTrigger>
                          <SelectContent>
                            {SCAM_KINDS.map((k) => (
                              <SelectItem key={k} value={k}>
                                {t(`scam.kind.${k}`)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                  </div>
                  {result === "scam" && !concerns ? <p className="text-sm text-act">{t("scam.needsConcern")}</p> : null}
                  {why(t("scam.findingWhy"))}
                  <Button type="button" className="tap" disabled={busy || !complete} onClick={() => run({ step: "finding", result: result as "scam" | "legit", kind: result === "scam" ? (kind as ScamKind) : null, answers, reason })}>
                    {t("scam.sendFinding")}
                  </Button>
                </div>
              </div>
            </Panel>
          ) : (
            <p className="text-sm text-muted-foreground">{t("scam.riskStarts")}</p>
          )
        ) : null}

        {answered ? (
          <Panel title={t(`scam.found.${answered.result}`)} hint={t("scam.foundBy", { name: answered.by, at: f.dateTime(answered.at) })}>
            <ul className="divide-y text-sm">
              {SCAM_CHECKS.map((k) => (
                <li key={k} className="flex items-center justify-between gap-4 px-4 py-2">
                  {t(`scam.check.${k}`)}
                  <Tag level={answered.answers[k] === "concern" ? "act" : "safe"}>{t(`scam.answer.${answered.answers[k] ?? "ok"}`)}</Tag>
                </li>
              ))}
            </ul>
            <p className="border-t px-4 py-3 text-sm">
              {answered.kind ? <span className="font-medium">{t(`scam.kind.${answered.kind}`)}. </span> : null}
              {answered.reason}
            </p>
          </Panel>
        ) : null}

        {stage === "decision" ? (
          <Panel title={t("scam.decideTitle")}>
            <div className="space-y-4 px-4 py-4 text-sm">
              {can.review && answered?.byId !== desk.userId ? (
                <>
                  <p>{t(`scam.decideText.${answered!.result}`)}</p>
                  {why(t("closure.decisionWhy"))}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" className="tap" disabled={busy || !enough} onClick={() => run({ step: "confirm", reason })}>
                      {t(`scam.confirm.${answered!.result}`)}
                    </Button>
                    <Button type="button" variant="outline" className="tap" disabled={busy || !enough} onClick={() => run({ step: "return", reason })}>
                      {t("scam.sendBack")}
                    </Button>
                  </div>
                </>
              ) : (
                <p>{t(can.review ? "scam.ownFinding" : "scam.leadDecides")}</p>
              )}
            </div>
          </Panel>
        ) : null}

        {c.decided ? (
          <Panel title={t(answered?.result === "scam" ? "scam.afterScam" : "scam.afterLegit")} hint={t("scam.decidedBy", { name: c.decided.by, at: f.dateTime(c.decided.at) })}>
            <div className="space-y-3 px-4 py-4 text-sm">
              <p>{c.decided.reason}</p>
              {answered?.result === "legit" ? (
                <p>{t("scam.staysWatched")}</p>
              ) : (
                <ol className="list-decimal space-y-3 pl-5">
                  <li>
                    {t("scam.next.block")}
                    <span className="mt-2 block">
                      {c.blocked ? (
                        <Tag level="safe">{t("scam.blockedBy", { name: c.blocked.by, at: f.dateTime(c.blocked.at) })}</Tag>
                      ) : can.propose ? (
                        <Button type="button" className="tap" disabled={busy} onClick={() => run({ step: "blocked" })}>
                          {t("scam.markBlocked")}
                        </Button>
                      ) : null}
                    </span>
                  </li>
                  <li>
                    {t("scam.next.close")}{" "}
                    {v.m.status === "active" ? (
                      <Link to="/closures" search={{ m: v.m.id }} className="font-medium underline underline-offset-4">
                        {t("plan.toClosure")}
                      </Link>
                    ) : null}
                  </li>
                  <li>{t("scam.next.report")}</li>
                </ol>
              )}
            </div>
          </Panel>
        ) : null}
      </div>
      <div className="hidden 2xl:block">
        <Facts v={v} now={now} />
      </div>
    </div>
  );
}

/** A signal Floodmark found itself, with the one question that decides it. */
export function SignalCard({ v, s, now }: { v: MerchantView; s: ApprovalSignal; now: string }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const left = useLeft();
  const act = useDeskAction();
  const open = useDeskFn("openScam");
  const aside = useDeskFn("setAsideScam");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const due = new Date(Date.parse(s.metAt) + SCAM_RULES.hours * 3_600_000).toISOString();
  const run = async <T,>(send: () => Promise<Result<T>>) => {
    setBusy(true);
    await act(send, { success: t("closure.recorded") });
    setBusy(false);
  };
  const enough = reason.trim().length >= SCAM_NOTE_MIN;
  return (
    <li className="space-y-3 px-4 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{v.m.name}</p>
        <Tag level={leftLevel(hoursLeft(due, now))}>{left(due, now)}</Tag>
      </div>
      <p>{t(s.before === null ? "scam.signalNoBefore" : "scam.signal", { rate: f.pct(s.rate), tries: f.num(s.tries), before: s.before === null ? "" : f.pct(s.before) })}</p>
      {v.cardTesting.alert ? (
        <p className="border border-watch bg-watch-soft px-3 py-2">
          {t("scam.maybeAttack")}{" "}
          <Link to="/attack" search={{ m: v.m.id }} className="font-medium underline underline-offset-4">
            {t("attack.title")}
          </Link>
        </p>
      ) : null}
      {permissions(desk).propose ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={`signal-${v.m.id}`}>{t("scam.signalWhy")}</Label>
            <Textarea id={`signal-${v.m.id}`} rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: SCAM_NOTE_MIN })}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="tap" disabled={busy || !enough} onClick={() => run(() => open({ data: { merchantId: v.m.id, trigger: "approval", metAt: s.metAt, note: reason } }))}>
              {t("scam.openCase")}
            </Button>
            <Button type="button" variant="outline" className="tap" disabled={busy || !enough} onClick={() => run(() => aside({ data: { merchantId: v.m.id, reason } }))}>
              {t("scam.setAside")}
            </Button>
          </div>
        </>
      ) : null}
    </li>
  );
}

/** For the triggers that reach the desk from outside: letters, alerts and issuers' reports. */
export function ScamForm({ merchants, preset, onOpened }: { merchants: MerchantView[]; preset: string | undefined; onOpened: (id: string) => void }) {
  const { t } = useI18n();
  const act = useDeskAction();
  const open = useDeskFn("openScam");
  const [merchantId, setMerchantId] = useState(merchants.some((v) => v.m.id === preset) ? preset! : "");
  const [trigger, setTrigger] = useState<ScamTrigger | "">("");
  const [when, setWhen] = useState(() => new Date().toISOString().slice(0, 16));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const v = merchants.find((x) => x.m.id === merchantId);
  const fresh = v ? isNewMerchant(v.m.onboarded_on, new Date().toISOString()) : true;
  const allowed = (x: ScamTrigger) => fresh || !NEW_ONLY.includes(x);
  const save = async () => {
    setBusy(true);
    let id = "";
    await act(
      async () => {
        const r = await open({ data: { merchantId, trigger: trigger as ScamTrigger, metAt: `${when}:00.000Z`, note } });
        if (r.ok) id = r.data.id;
        return r;
      },
      { success: t("scam.openedToast") },
    );
    setBusy(false);
    if (id) onOpened(id);
  };
  return (
    <Panel title={t("scam.formTitle")} hint={t("scam.formHint")}>
      <div className="space-y-4 px-4 py-4">
        <MerchantSelect merchants={merchants} value={merchantId} onChange={(id) => { setMerchantId(id); setTrigger(""); }} placeholder={t("scam.choose")} />
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t("scam.triggerLabel")}</legend>
          {SCAM_TRIGGERS.filter((x) => x !== "approval").map((x) => (
            <label key={x} className={cn("flex items-start gap-2 py-1.5 text-sm", allowed(x) ? "cursor-pointer" : "text-muted-foreground")}>
              <input type="radio" name="scam-trigger" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={!allowed(x)} checked={trigger === x} onChange={() => setTrigger(x)} />
              <span>
                {t(`scam.trigger.${x}`)}
                {NEW_ONLY.includes(x) ? <span className="block text-xs text-muted-foreground">{t("scam.newOnly")}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor="scam-when">{t("scam.when")}</Label>
          <Input id="scam-when" type="datetime-local" className="tap w-60" value={when} max={new Date().toISOString().slice(0, 16)} onChange={(e) => setWhen(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="scam-note">{t("scam.note")}</Label>
          <Textarea id="scam-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: SCAM_NOTE_MIN })}</p>
        </div>
        <Button type="button" className="tap" disabled={busy || !v || !trigger || !when || note.trim().length < SCAM_NOTE_MIN} onClick={save}>
          {t("scam.openCase")}
        </Button>
      </div>
    </Panel>
  );
}
