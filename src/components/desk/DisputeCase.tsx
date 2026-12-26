import { useState } from "react";
import { Check, Circle, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DisputeRow } from "@/lib/desk/types";
import { ROUTES, SCHEME_CODES, SCHEME_SOURCES, needsLead, type CaseState, type DisputeReason, type Network, type RouteName, type StepEvent } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "./bits";

/** The scheme's path, with where this dispute is on it and who has to act by when. */
export function CasePath({ d, state, today }: { d: DisputeRow; state: CaseState; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  // Once a case is over only what happened matters. One decided before the desk kept steps has a result and nothing in between.
  const steps = state.turn === null ? state.steps.filter((s) => s.state === "done") : state.steps;
  return (
    <section>
      <h3 className="text-sm font-semibold">{t("desk.step.title")}</h3>
      <ol className="mt-2 border">
        {steps.map((s) => {
          const Icon = s.state === "done" ? Check : s.state === "now" ? CircleDot : Circle;
          return (
            <li key={s.key} aria-current={s.state === "now" ? "step" : undefined} className={cn("grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-2 border-b px-3 py-2 text-sm last:border-b-0", s.state === "now" && "bg-accent", s.state === "later" && "text-muted-foreground")}>
              <Icon className={cn("mt-0.5 size-4", s.state === "done" && "text-safe", s.state === "now" && "text-primary")} aria-hidden="true" />
              <span className="min-w-0">
                <span className={cn(s.state === "now" && "font-semibold")}>{t(`desk.step.name.${state.route}.${s.key}` as "desk.step.name.mastercard.reply")}</span>
                <span className="block text-xs text-muted-foreground">
                  {t(`desk.step.by.${s.by}`)}
                  {s.days ? ` · ${t("desk.step.within", { days: f.days(s.days) })}` : ""}
                </span>
              </span>
              <span className="num text-right text-xs">
                {s.state === "done" ? (s.on ? f.date(s.on) : t("desk.step.noDate")) : s.state === "now" ? (s.limit ? `${t("desk.step.until", { date: f.date(s.limit) })} (${f.rel(s.limit, today)})` : s.days ? t("desk.step.noDate") : "") : ""}
              </span>
            </li>
          );
        })}
        {state.turn === "scheme" ? <li className="bg-accent px-3 py-2 text-sm font-semibold">{t("desk.step.ruling")}</li> : null}
        {state.outcome ? (
          <li className="flex items-center justify-between gap-3 border-t px-3 py-2 text-sm">
            {t(d.status === "accepted" ? "desk.step.accepted" : "desk.step.over")} <Tag level={state.outcome === "won" ? "safe" : "act"}>{t(`outcome.${state.outcome}`)}</Tag>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

/** Records what happened next, once the reply is out. */
export function NextStep({ d, state, today }: { d: DisputeRow; state: CaseState; today: string }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const record = useDeskFn("recordStep");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (state.next.length === 0) return null;
  const locked = state.next.filter((x) => needsLead(state.route, x) && !can.review);
  const save = async (step: StepEvent) => {
    setBusy(true);
    const done = await act(() => record({ data: { disputeId: d.id, step, note } }), { success: t("desk.step.saved") });
    setBusy(false);
    if (done) setNote("");
  };
  const late = state.limit !== null && state.limit < today;
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">{t(state.turn === "us" ? "desk.step.ourTurn" : state.turn === "scheme" ? "desk.step.rulingTurn" : "desk.step.issuerTurn")}</h3>
      {late ? <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">{t(state.turn === "us" ? "desk.step.weAreLate" : "desk.step.issuerLate", { date: f.date(state.limit) })}</p> : null}
      {can.disputes ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="step-note">{t("desk.step.note")}</Label>
            <Textarea id="step-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
          </div>
          <div className="flex flex-wrap gap-2">
            {state.next.map((x) => (
              <Button key={x} type="button" variant="outline" className="tap" disabled={busy || note.trim().length < 10 || locked.includes(x)} onClick={() => save(x)}>
                {t(`desk.step.do.${x}`)}
              </Button>
            ))}
          </div>
          {locked.length ? <p className="text-xs text-muted-foreground">{t("desk.step.leadOnly", { what: locked.map((x) => t(`desk.step.do.${x}`)).join(", ") })}</p> : null}
          {state.route === "visa_fraud" && state.turn === "us" ? <p className="text-xs text-muted-foreground">{t("desk.step.arbitrationCost")}</p> : null}
        </>
      ) : null}
    </section>
  );
}

const REASONS: DisputeReason[] = ["fraud", "not_received", "not_as_described", "cancelled_subscription", "duplicate"];
const ROUTE_NAMES: RouteName[] = ["visa_fraud", "visa_other", "mastercard"];

/** The codes and time limits the desk works with, and where they were read. */
export function SchemeRules() {
  const { t } = useI18n();
  const f = useFmt();
  const th = "px-4 py-2 font-medium";
  const link = "underline underline-offset-4";
  const days = (r: RouteName, key: string) => {
    const s = ROUTES[r].find((x) => x.key === key);
    return s?.days ? `${f.days(s.days)}${key === "arbitration" ? ` (${t(`desk.step.by.${s.by}`)})` : ""}` : "–";
  };
  return (
    <Panel title={t("desk.rules.title")} hint={t("desk.rules.hint")}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className={th}>{t("desk.winRateCol.reason")}</th>
              {(["visa", "mastercard"] as Network[]).map((n) => (
                <th key={n} className={th}>
                  {t(`network.${n}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {REASONS.map((r) => (
              <tr key={r}>
                <td className="px-4 py-2">{t(`disputeReason.${r}`)}</td>
                <td className="num px-4 py-2">{SCHEME_CODES.visa[r]}</td>
                <td className="num px-4 py-2">{SCHEME_CODES.mastercard[r]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-t text-left text-sm">
          <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className={th}>{t("desk.rules.path")}</th>
              <th className={th}>{t("desk.rules.reply")}</th>
              <th className={th}>{t("desk.rules.pushBack")}</th>
              <th className={th}>{t("desk.rules.answer")}</th>
              <th className={th}>{t("desk.rules.file")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ROUTE_NAMES.map((r) => (
              <tr key={r}>
                <td className="px-4 py-2">{t(`desk.rules.route.${r}`)}</td>
                <td className="px-4 py-2">{days(r, "reply")}</td>
                <td className="px-4 py-2">{days(r, r === "visa_fraud" ? "answer" : "escalation")}</td>
                <td className="px-4 py-2">{days(r, "response")}</td>
                <td className="px-4 py-2">{days(r, "arbitration")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 border-t px-4 py-3 text-xs text-muted-foreground">
        <p>{t("desk.rules.desk")}</p>
        <p>
          {t("desk.rules.checked", { date: f.date(SCHEME_SOURCES.checkedOn) })}{" "}
          <a className={link} href={SCHEME_SOURCES.mastercard} target="_blank" rel="noopener">
            {t("desk.rules.sourceMastercard")}
          </a>
          ,{" "}
          <a className={link} href={SCHEME_SOURCES.visaCodes} target="_blank" rel="noopener">
            {t("desk.rules.sourceVisa")}
          </a>
          ,{" "}
          <a className={link} href={SCHEME_SOURCES.visaDays} target="_blank" rel="noopener">
            {t("desk.rules.sourceVisaDays")}
          </a>
          . {t("desk.rules.caveat")}
        </p>
      </div>
    </Panel>
  );
}
