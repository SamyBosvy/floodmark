import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type TKey } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { draftSources } from "@/lib/desk/figures";
import { decisionsQuery, evidenceQuery, portfolioQuery } from "@/lib/desk/queries";
import { permissions, useBlockText, useDesk, useDeskAction } from "@/lib/desk/session";
import { LOCKING_STATUSES, type AiDraftRow, type AuditRow, type DecisionRow, type DecisionStatus, type ProposalJson } from "@/lib/desk/types";
import { addDays, diffDays } from "@/lib/format";
import { SOURCE_FIELDS, analyseDraft, buildCheckpoints, factsFromSnapshot, figuresChanged, reserveOnDay, type Block, type FigureChange, type Level, type ProposalEffect } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Tag } from "./bits";

const FIELDS = new Set(SOURCE_FIELDS);

export function useProposalText() {
  const { t } = useI18n();
  const f = useFmt();
  return (p: ProposalJson): string => {
    if ("type" in p) return p.type === "fixed" ? t("decisions.p.fixed", { amount: f.eur(p.amount) }) : t("decisions.p.rolling", { pct: f.share(p.percentage), days: p.daysHeld });
    if ("monthlySalesLimit" in p) return t("decisions.p.limit", { amount: f.eur(p.monthlySalesLimit) });
    if ("days" in p) return t("decisions.p.payout_delay", { days: p.days });
    if ("band" in p) return t("decisions.p.score_override", { band: p.band });
    if (p.action === "close_account") return t("decisions.p.close_account");
    return t(p.action === "reply" ? "decisions.p.reply" : "decisions.p.accept_loss", { ref: p.disputeRef });
  };
}

/** How a proposed reserve fills up after approval, with a date picker for the day that matters, such as an event. */
export function BuildUp({ effect, today }: { effect: ProposalEffect; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  const [day, setDay] = useState("");
  if (effect.buildDays <= 0) return null;
  if (!Number.isFinite(effect.buildDays)) return <p className="border-t px-4 py-3 text-sm font-medium text-act">{t("calc.buildNever")}</p>;
  const left = (reserve: number) => Math.max(0, effect.after.ead - reserve);
  const ahead = day ? diffDays(day, today) : null;
  const row = (n: number, strong = false) => {
    const reserve = reserveOnDay(effect, n);
    return (
      <tr key={n} className={cn(strong && "bg-accent font-medium")}>
        <td className="px-4 py-1.5">{n === 0 ? t("calc.buildApproval") : f.date(addDays(today, n))}</td>
        <td className="num px-4 py-1.5 text-right">{f.eur(reserve)}</td>
        <td className="num px-4 py-1.5 text-right">{f.eur(left(reserve))}</td>
      </tr>
    );
  };
  return (
    <div className="border-t">
      <h3 className="px-4 pt-3 text-sm font-semibold">{t("calc.buildTitle")}</h3>
      <p className="px-4 text-xs text-muted-foreground">{t("calc.buildNote", { days: f.days(effect.buildDays) })}</p>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-1 font-medium">{t("calc.buildDate")}</th>
              <th className="px-4 py-1 text-right font-medium">{t("term.reserve")}</th>
              <th className="px-4 py-1 text-right font-medium">{t("term.uncovered")}</th>
            </tr>
          </thead>
          <tbody>
            {buildCheckpoints(effect.buildDays).map((n) => row(n))}
            {ahead !== null && ahead >= 0 ? row(ahead, true) : null}
          </tbody>
        </table>
      </div>
      <label className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
        {t("calc.buildPick")}
        <input type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} className="tap border bg-card px-2" />
      </label>
    </div>
  );
}

const STATUS_LEVEL: Record<DecisionStatus, Level | "neutral"> = { Draft: "neutral", Submitted: "watch", Approved: "safe", Returned: "watch", Rejected: "act" };
export function DecisionStatusTag({ status }: { status: DecisionStatus }) {
  const { t } = useI18n();
  return <Tag level={STATUS_LEVEL[status]}>{t(`decisionStatus.${status}`)}</Tag>;
}

/** The rules that stop a proposal, in plain words. */
export function BlockList({ blocks, title }: { blocks: Block[]; title: TKey }) {
  const { t } = useI18n();
  const text = useBlockText();
  if (blocks.length === 0) return null;
  return (
    <div role="alert" className="border border-act bg-act-soft px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
        {t(title)}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {blocks.map((b) => (
          <li key={b.code}>{text(b)}</li>
        ))}
      </ul>
    </div>
  );
}

/** An AI draft: labelled until a person accepts or edits it, with every uncited sentence and unsupported figure marked. */
export function DraftCard({ draft, evidenceRefs, proposal, compact }: { draft: AiDraftRow; evidenceRefs: ReadonlySet<string>; proposal?: ProposalJson | undefined; compact?: boolean }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const desk = useDesk();
  const act = useDeskAction();
  const resolve = useDeskFn("resolveDraft");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const text = draft.edited_text ?? draft.text;
  const [value, setValue] = useState(text);
  // Figures are checked once the sources are loaded. Until then only the citations are.
  const { data: evidence } = useQuery(evidenceQuery(desk.workspaceId));
  const { data: portfolio } = useQuery(portfolioQuery(desk.workspaceId));
  const sources = useMemo(
    () => (evidence && portfolio ? draftSources(draft, evidence.filter((e) => e.merchant_id === draft.merchant_id), portfolio.thresholds, proposal) : undefined),
    [draft, evidence, portfolio, proposal],
  );
  const analysis = useMemo(() => analyseDraft(text, evidenceRefs, FIELDS, sources), [text, evidenceRefs, sources]);
  const view = portfolio?.merchants.find((x) => x.m.id === draft.merchant_id);
  const changed = sources && view ? figuresChanged(analysis.citedFields, sources.facts, factsFromSnapshot({ ...view.inputs, ...view.exposure }, portfolio?.thresholds)) : [];
  const show = (c: FigureChange, v: number) => (c.kind === "eur" ? f.eur(v) : c.kind === "pct" ? f.pct(v / 100) : f.days(Math.round(v)));
  const { data: decisions } = useQuery(decisionsQuery(desk.workspaceId));
  const lockedBy = decisions?.find((d) => d.ai_draft_id === draft.id && LOCKING_STATUSES.includes(d.status));
  const open = !lockedBy && (draft.status === "pending" || draft.status === "edited");
  const label: TKey = draft.status === "accepted" ? "ai.accepted" : draft.status === "edited" ? "ai.edited" : draft.status === "rejected" ? "ai.rejected" : draft.source === "template" ? "ai.template" : "ai.label";
  const run = async (action: "accept" | "edit" | "reject") => {
    setBusy(true);
    const done = await act(() => resolve({ data: action === "edit" ? { id: draft.id, action, editedText: value } : { id: draft.id, action } }), {
      success: t(action === "accept" ? "ai.acceptedOk" : action === "edit" ? "ai.editedOk" : "ai.rejectedOk"),
    });
    setBusy(false);
    if (done !== null) setEditing(false);
  };
  return (
    <article className={cn("border bg-card", draft.status === "rejected" && "opacity-70")}>
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Tag level={draft.status === "accepted" ? "safe" : draft.status === "rejected" ? "neutral" : "watch"}>{t(label)}</Tag>
        <span className="text-xs font-medium">{t(`ai.kind.${draft.kind}`)}</span>
        <span className="text-xs text-muted-foreground">
          {t("ai.dataDate", { date: f.date(draft.snapshot_date) })} · {draft.created_by_name}
        </span>
      </header>
      <div className="px-4 py-3">
        {editing ? (
          <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={compact ? 6 : 9} className="text-sm" aria-label={t("ai.edit")} />
        ) : (
          <p className="text-sm leading-relaxed">
            {analysis.sentences.map((s, i) => (
              <span key={i}>
                <span className={cn(!s.ok && "bg-highlight px-0.5")}>{s.text}</span>
                {!s.ok ? <span className="mx-1 border border-act px-1 text-[11px] font-medium text-act">{s.wrongFigures.length ? t("ai.wrongFigure", { figures: s.wrongFigures.join(", ") }) : t(s.unknown.length ? "ai.unknownCitation" : "ai.uncited")}</span> : null}{" "}
              </span>
            ))}
          </p>
        )}
        <p className={cn("mt-3 text-xs", analysis.ok ? "text-muted-foreground" : "font-medium text-act")}>
          {analysis.ok
            ? t(sources && draft.snapshot ? "ai.allChecked" : "ai.allCited", { date: f.date(draft.snapshot_date) })
            : t("ai.uncitedCount", { n: analysis.sentences.filter((s) => !s.ok).length })}
        </p>
        {changed.length ? (
          <div className="mt-2 border-l-2 border-watch pl-3 text-xs">
            <p className="font-medium">{t("ai.changedSince")}</p>
            <ul>
              {changed.map((c) => (
                <li key={c.field} className="num">
                  {td(`ai.field.${c.field.replace(".", "_")}`)}{f.colon}{t("calc.thenNow", { then: show(c, c.then), now: show(c, c.now) })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {lockedBy ? <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("ai.locked", { ref: lockedBy.ref })}</p> : null}
      {open && permissions(desk).draft ? (
        <footer className="flex flex-wrap gap-2 border-t px-4 py-2">
          {editing ? (
            <>
              <Button type="button" size="sm" className="tap" disabled={busy} onClick={() => run("edit")}>
                {t("ai.saveEdit")}
              </Button>
              <Button type="button" size="sm" variant="outline" className="tap" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" size="sm" className="tap" disabled={busy || !analysis.ok} onClick={() => run("accept")}>
                {t("ai.accept")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="tap"
                disabled={busy}
                onClick={() => {
                  setValue(text);
                  setEditing(true);
                }}
              >
                {t("ai.edit")}
              </Button>
              <Button type="button" size="sm" variant="outline" className="tap" disabled={busy} onClick={() => run("reject")}>
                {t("ai.reject")}
              </Button>
            </>
          )}
        </footer>
      ) : null}
    </article>
  );
}

type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "");
/** Said already by the action's own name, or too long to repeat. */
const NOT_SHOWN = new Set(["status", "kind", "text", "source", "type", "attempted", "snapshot", "snapshot_date", "task", "owner_id", "marks", "note", "review", "accounts", "figures", "standard", "conditions", "seats", "closure", "on", "lang", "left", "reserve", "plan", "start", "first", "case", "at", "answers", "late"]);

/** What a log entry changed, in plain sentences. An unknown field is shown as it was stored rather than hidden. */
export function useAuditChange() {
  const { t, td } = useI18n();
  const f = useFmt();
  const proposal = useProposalText();
  return (r: Pick<AuditRow, "before" | "after">): string[] => {
    const a = isFields(r.before) ? r.before : {};
    const b = isFields(r.after) ? r.after : {};
    const out: string[] = [];
    const change = (from: string | null, to: string) => (from && from !== to ? `${from} → ${to}` : to);
    const value = (v: unknown) => (typeof v !== "number" ? String(v) : v > 0 && v < 1 ? f.rate(v) : f.num(v, Number.isInteger(v) ? 0 : 1));
    for (const [k, v] of Object.entries(b)) {
      const old = a[k];
      if (k === "proposal" && isFields(v)) out.push(change(isFields(old) ? proposal(old as unknown as ProposalJson) : null, proposal(v as unknown as ProposalJson)));
      else if (k === "blocks" && Array.isArray(v)) {
        const detail = Array.isArray(b["detail"]) ? (b["detail"] as unknown[]) : [];
        v.forEach((code, i) => out.push(td(`block.${String(code)}`, isFields(detail[i]) ? (detail[i] as Record<string, string | number>) : undefined)));
      } else if (k === "detail" || NOT_SHOWN.has(k) || v === null || v === undefined) continue;
      else if (k === "effect" && isFields(v)) {
        const was = isFields(old) ? old : {};
        const to = v["target_balance"] ?? v["balance"];
        const from = was["target_balance"] ?? was["balance"];
        if (typeof to === "number") out.push(`${t("term.reserve")}${f.colon}${change(typeof from === "number" ? f.eur(from) : null, f.eur(to))}`);
      } else if (k === "value") out.push(change(old === undefined ? null : value(old), value(v)));
      else if (k === "snapshot_age_days") out.push(`${t("audit.dataAge")}${f.colon}${change(typeof old === "number" ? f.days(old) : null, f.days(Number(v)))}`);
      else if (k === "evidence" || k === "cited") {
        if (list(v)) out.push(`${t("audit.evidence")}${f.colon}${list(v)}`);
      } else if (k === "role") out.push(change(old ? td(`roles.${String(old)}`) : null, td(`roles.${String(v)}`)));
      else if (k === "owner") out.push(`${t("tasks.owner")}${f.colon}${change(old ? String(old) : null, String(v))}`);
      else if (k === "due_on") out.push(`${t("tasks.due")}${f.colon}${change(old ? f.date(String(old)) : null, f.date(String(v)))}`);
      else if (k === "score" && typeof v === "number" && isFields(b["marks"])) out.push(t("quality.scoreIs", { n: v }));
      else if (k === "ground") out.push(td(`closure.ground.${String(v)}`));
      else if (k === "last_day") out.push(`${t("closure.lastDay")}${f.colon}${f.date(String(v))}`);
      else if (k === "last_delivery") out.push(`${t("closure.lastDelivery")}${f.colon}${f.date(String(v))}`);
      else if (k === "match") out.push(`MATCH ${String(v)}${f.colon}${td(`closure.code.${String(v)}`)}`);
      else if (k === "letter") out.push(td(`closure.letterName.${String(v)}`));
      else if (k === "amount" && typeof v === "number") out.push(f.eur(v));
      else if (k === "grade") out.push(`${t("credit.says")}${f.colon}${td(`credit.grade.${String(v)}`)}`);
      else if (k === "reserve_asked" && typeof v === "number") out.push(t("credit.asked", { reserve: f.eur(v) }));
      else if (k === "outcome") out.push(td(b["plan"] ? `plan.outcome.${String(v)}` : `credit.outcome.${String(v)}`));
      else if (k === "trigger") out.push(td(`scam.trigger.${String(v)}`));
      else if (k === "met_at") out.push(t("scam.metAt", { at: f.dateTime(String(v)) }));
      else if (k === "due") out.push(t("scam.dueAt", { at: f.dateTime(String(v)) }));
      else if (k === "result") out.push(td(`scam.found.${String(v)}`));
      else if (k === "scam_kind") out.push(td(`scam.kind.${String(v)}`));
      else if (k === "measure") out.push(td(`plan.measure.${String(v)}`));
      else if (k === "length") out.push(t("credit.months", { n: Number(v) }));
      else if (k === "causes" && Array.isArray(v)) out.push(v.map((x) => td(`disputeReason.${String(x)}`)).join(", "));
      else if (k === "measures" && Array.isArray(v)) out.push(v.map((x) => (isFields(x) ? `${td(`plan.measure.${String(x["key"])}`)} (${f.date(String(x["due"]))})` : "")).join("; "));
      else if (k === "step") out.push(td(`desk.step.event.${String(v)}`));
      else if (k === "next_review") out.push(`${t("reviews.next")}${f.colon}${f.date(String(v))}`);
      else if (k === "uncovered" && typeof v === "number") out.push(`${t("term.uncovered")}${f.colon}${f.eur(v)}`);
      else if (k === "band") out.push(td(`band.${String(v)}`));
      else if (k === "triggers") {
        if (Array.isArray(v) && v.length) out.push(v.map((x) => td(`reviews.kind.${String(x)}`)).join(", "));
      } else if (k === "dated_on") out.push(f.date(String(v)));
      else out.push(`${k.replaceAll("_", " ")}${f.colon}${change(old === undefined || isFields(old) ? null : value(old), isFields(v) || Array.isArray(v) ? JSON.stringify(v) : value(v))}`);
    }
    return out;
  };
}

export function decisionAgeDays(d: DecisionRow, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d.snapshot_date}T00:00:00Z`)) / 86400000);
}
