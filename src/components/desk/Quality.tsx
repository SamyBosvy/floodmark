import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { NOTE_MIN, handlersOf, mayScore, settledMarks, type CaseStatus, type QualityRecord } from "@/lib/desk/quality-log";
import { useDesk, useDeskAction, type permissions } from "@/lib/desk/session";
import type { AuditRow, DecisionRow, DisputeRow } from "@/lib/desk/types";
import { CALIBRATION_SIZE, CRITERIA, CRITICAL, MARKS, PASS_MARK, SAMPLE_SIZE, SCHEME_CODES, WEIGHTS, agreement, needsNote, schemeReplyLimit, scoreOf, summarise, type ChecklistResult, type Criterion, type Flag, type Mark, type Marks } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Empty, Panel, Stat, Tag } from "./bits";

export interface SampleCase {
  ref: string;
  d: DisputeRow;
  check: ChecklistResult;
  flags: Flag[];
  random: boolean;
  calibrate: boolean;
  rec: QualityRecord | undefined;
  status: CaseStatus;
  merchant: string;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="num text-sm">{children}</dd>
    </div>
  );
}

/** One row per criterion, one choice each. Plain radio buttons, so the arrow keys and a screen reader work as expected. */
function MarkSheet({ name, marks, onChange }: { name: string; marks: Partial<Marks>; onChange: (m: Partial<Marks>) => void }) {
  const { t } = useI18n();
  return (
    <div className="divide-y border">
      {CRITERIA.map((c) => (
        <fieldset key={c} className="grid items-center gap-x-4 gap-y-2 px-3 py-2.5 xl:grid-cols-[minmax(0,1fr)_auto]">
          <legend className="sr-only">{t(`quality.criterion.${c}`)}</legend>
          <div className="min-w-0">
            <p className="text-sm font-medium" aria-hidden="true">
              {t(`quality.criterion.${c}`)} <span className="num text-xs font-normal text-muted-foreground">{t("quality.weight", { n: WEIGHTS[c] })}</span>
              {CRITICAL.includes(c) ? <span className="text-xs font-normal text-act"> · {t("quality.critical")}</span> : null}
            </p>
            <p className="text-xs text-muted-foreground">{t(`quality.ask.${c}`)}</p>
          </div>
          <div className="inline-flex justify-self-start border">
            {MARKS.map((m) => (
              <label key={m} className={cn("tap flex cursor-pointer items-center px-2.5 text-xs font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", marks[c] === m ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
                <input type="radio" className="sr-only" name={`${name}-${c}`} checked={marks[c] === m} onChange={() => onChange({ ...marks, [c]: m })} />
                {t(`quality.mark.${m}`)}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
const isFull = (m: Partial<Marks>): m is Marks => CRITERIA.every((c) => m[c]);

function MarkForm({ d, kind, start }: { d: DisputeRow; kind: "score" | "agree"; start: Partial<Marks> }) {
  const { t } = useI18n();
  const act = useDeskAction();
  const score = useDeskFn("scoreCase");
  const agree = useDeskFn("agreeCase");
  const [marks, setMarks] = useState<Partial<Marks>>(start);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const settle = kind === "agree";
  const full = isFull(marks) ? marks : null;
  const result = full ? scoreOf(full) : null;
  const noteOk = note.trim().length >= NOTE_MIN || (!settle && full !== null && !needsNote(full));
  const save = async () => {
    if (!full) return;
    setBusy(true);
    await act(() => (settle ? agree : score)({ data: { disputeId: d.id, marks: full, note } }), { success: t(settle ? "quality.settled" : "quality.saved") });
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <MarkSheet name={kind} marks={marks} onChange={setMarks} />
      <div className="space-y-1.5">
        <Label htmlFor="quality-note">{t(settle ? "quality.settleNote" : "quality.note")}</Label>
        <Textarea id="quality-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
        {settle ? null : <p className="text-xs text-muted-foreground">{t("quality.noteHint")}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className="tap" disabled={busy || result?.total == null || !noteOk} onClick={save}>
          {t(settle ? "quality.settle" : "quality.save")}
        </Button>
        {result?.total != null ? (
          <p className="num flex items-center gap-2 text-sm" aria-live="polite">
            {t("quality.scoreNow", { n: result.total })} <Tag level={result.passed ? "safe" : "act"}>{t(result.passed ? "quality.pass" : "quality.fail")}</Tag>
          </p>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{t("quality.permanent")}</p>
    </div>
  );
}

function MarkText({ mark, differs }: { mark: Mark; differs?: boolean }) {
  const { t } = useI18n();
  return <span className={cn(differs && "font-semibold", mark === "missed" ? "text-act" : mark === "partly" ? "text-watch" : "")}>{t(`quality.mark.${mark}`)}</span>;
}

/** The reviewers side by side, with the points they marked differently standing out, and what was agreed. */
function Reviewers({ rec }: { rec: QualityRecord }) {
  const { t } = useI18n();
  const columns = rec.agreed ? [...rec.scores, rec.agreed] : rec.scores;
  const [a, b] = rec.scores;
  const same = a && b ? CRITERIA.filter((c) => a.marks[c] === b.marks[c]).length : 0;
  return (
    <div className="space-y-3">
      {a && b ? <p className="text-sm">{t("quality.agreeOn", { same, all: CRITERIA.length })}</p> : null}
      <div className="overflow-x-auto border">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs text-muted-foreground">
            <tr>
              <td className="px-3 py-2" />
              {columns.map((s, i) => (
                <th key={i} scope="col" className="px-3 py-2 font-medium">
                  {s === rec.agreed ? `${t("quality.agreed")} (${s.by})` : s.by}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {CRITERIA.map((c) => {
              const differs = Boolean(a && b && a.marks[c] !== b.marks[c]);
              return (
                <tr key={c} className={cn(differs && "bg-watch-soft")}>
                  <th scope="row" className="px-3 py-2 font-normal">
                    {t(`quality.criterion.${c}`)}
                  </th>
                  {columns.map((s, i) => (
                    <td key={i} className="px-3 py-2">
                      <MarkText mark={s.marks[c]} differs={differs} />
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr className="font-medium">
              <th scope="row" className="px-3 py-2 font-medium">
                {t("quality.score")}
              </th>
              {columns.map((s, i) => {
                const r = scoreOf(s.marks);
                return (
                  <td key={i} className="num px-3 py-2">
                    {r.total} · {t(r.passed ? "quality.pass" : "quality.fail")}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      {columns.filter((s) => s.note).map((s, i) => (
        <p key={i} className="text-sm">
          <span className="font-medium">{s === rec.agreed ? t("quality.agreed") : s.by}</span> – {s.note}
        </p>
      ))}
    </div>
  );
}

export function QualityCaseFile({ c, can, decisions, audit }: { c: SampleCase; can: ReturnType<typeof permissions>; decisions: readonly DecisionRow[]; audit: readonly AuditRow[] }) {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const { d, rec } = c;
  const may = mayScore({ id: desk.userId ?? "", name: desk.name, mayScore: can.propose, mayAgree: can.review }, d, rec, handlersOf(d, decisions, audit));
  const mine = rec?.scores.find((s) => s.byId === desk.userId);
  const settled = settledMarks(rec, c.calibrate);
  const both = (rec?.scores.length ?? 0) > 1;
  // Marks open up once they can no longer influence anyone.
  const shown = !rec ? null : both || settled ? rec : mine ? { scores: [mine], agreed: null } : null;
  const canMark = may === "yes" && c.status !== "done";
  const known = Boolean(settled || both || mine);
  const why = c.status === "done" || both ? null : may === "yes" ? (c.status === "second" ? "blind" : null) : may === "done" ? "done" : may;
  return (
    <Panel title={`${c.ref} · ${c.merchant}`} hint={c.flags.length ? c.flags.map((x) => t(`quality.why.${x}`)).join(" · ") : t("quality.why.random")}>
      <div className="space-y-5 px-4 py-4">
        <section>
          <h3 className="text-sm font-semibold">
            {t("quality.file", { what: t(d.status === "accepted" ? "quality.did.accepted" : "quality.did.replied") })}
          </h3>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
            <Fact label={t("quality.fact.reason")}>
              {t(`disputeReason.${d.reason}`)} ({t(`network.${d.network}`)} {SCHEME_CODES[d.network][d.reason]})
            </Fact>
            <Fact label={t("quality.fact.amount")}>{f.eur(d.amount)}</Fact>
            <Fact label={t("quality.fact.paid")}>{f.date(d.payment_date)}</Fact>
            <Fact label={t("quality.fact.opened")}>{f.date(d.opened_on)}</Fact>
            <Fact label={t("quality.fact.due")}>{f.date(d.reply_deadline)}</Fact>
            <Fact label={t("quality.fact.limit")}>{f.date(schemeReplyLimit(d))}</Fact>
            <Fact label={t("quality.fact.sent")}>{d.status === "accepted" ? "–" : d.sent_at ? f.date(d.sent_at.slice(0, 10)) : t("quality.notRecorded")}</Fact>
            <Fact label={t("quality.fact.outcome")}>{!known ? <span className="text-muted-foreground">{t("quality.outcomeHidden")}</span> : d.outcome ? t(`outcome.${d.outcome}`) : "–"}</Fact>
          </dl>
        </section>
        <section>
          <h3 className="text-sm font-semibold">{t("quality.evidence")}</h3>
          <ul className="mt-2 grid gap-x-6 text-sm md:grid-cols-2">
            {c.check.items.map((x) => (
              <li key={x.type} className="flex items-baseline justify-between gap-3 border-b py-1.5">
                <span className="min-w-0">
                  {td(`evidenceType.${x.type}`)} {x.required ? null : <span className="text-xs text-muted-foreground">({t("quality.optional")})</span>}
                </span>
                <span className={cn("shrink-0 text-xs", x.status === "attached" ? "text-safe" : x.required ? "text-act" : "text-muted-foreground")}>{t(`quality.evidenceState.${x.status}`)}</span>
              </li>
            ))}
          </ul>
        </section>
        {why ? <p className="border bg-muted px-3 py-2 text-sm">{t(`quality.no.${why}`)}</p> : null}
        {canMark ? (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">{t("quality.marks")}</h3>
            <MarkForm d={d} kind="score" start={{}} />
          </section>
        ) : null}
        {shown ? (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">{t(both ? "quality.compare" : mine ? "quality.marks" : "quality.tab.results")}</h3>
            <Reviewers rec={shown} />
          </section>
        ) : null}
        {c.status === "settle" ? (
          can.review ? (
            <section className="space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{t("quality.settleTitle")}</h3>
              <p className="text-sm">{t("quality.settleLead")}</p>
              <MarkForm d={d} kind="agree" start={sameMarks(rec)} />
            </section>
          ) : (
            <p className="text-sm text-muted-foreground">{t("quality.settleWho")}</p>
          )
        ) : null}
      </div>
    </Panel>
  );
}
/** The points both reviewers marked alike are filled in; the lead decides only the others. */
function sameMarks(rec: QualityRecord | undefined): Partial<Marks> {
  const [a, b] = rec?.scores ?? [];
  return a && b ? Object.fromEntries(CRITERIA.filter((c) => a.marks[c] === b.marks[c]).map((c) => [c, a.marks[c]])) : {};
}

export function QualityResults({ sample }: { sample: readonly SampleCase[] }) {
  const { t } = useI18n();
  const f = useFmt();
  const settled = sample.map((c) => settledMarks(c.rec, c.calibrate)).filter((m): m is Marks => m !== null);
  const s = summarise(settled);
  const pairs = sample.map((c) => c.rec?.scores ?? []).filter((x) => x.length === 2);
  const agree = pairs.length ? pairs.reduce((x, [a, b]) => x + agreement(a!.marks, b!.marks), 0) / pairs.length : null;
  const lost = s.lost.filter((x) => x.share > 0);
  const pct = (x: number | null) => (x === null ? "–" : f.pct(x, 0));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("quality.result.checked")} value={`${s.checked} / ${sample.length}`} sub={s.critical ? t("quality.result.critical", { n: s.critical }) : t("quality.result.noCritical")} />
        <Stat label={t("quality.result.passed")} value={pct(s.checked ? s.passed / s.checked : null)} sub={t("quality.result.passMark", { n: PASS_MARK })} />
        <Stat label={t("quality.result.average")} value={s.average === null ? "–" : f.num(s.average, 0)} />
        <Stat label={t("quality.result.agreement")} value={pct(agree)} sub={pairs.length ? t("quality.result.pairs", { n: pairs.length }) : t("quality.result.none")} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title={t("quality.lostTitle")} hint={t("quality.lostHint")}>
          {lost.length === 0 ? (
            <Empty>{s.checked ? t("quality.noLoss") : t("quality.unmarked")}</Empty>
          ) : (
            <ul className="space-y-4 px-4 py-4">
              {lost.map((x) => (
                <li key={x.criterion} className="space-y-1.5 text-sm">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{t(`quality.criterion.${x.criterion}`)}</span>
                    <span className="num text-xs text-muted-foreground">{t("quality.lostOf", { share: f.pct(x.share, 0), n: x.judged })}</span>
                  </p>
                  <div className="h-2.5 bg-muted" aria-hidden="true">
                    <div className="h-full bg-water" style={{ width: `${x.share * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("quality.fixTitle")}>
          {lost.length === 0 ? (
            <Empty>{s.checked ? t("quality.noLoss") : t("quality.unmarked")}</Empty>
          ) : (
            <ol className="divide-y">
              {lost.slice(0, 2).map((x) => (
                <Fix key={x.criterion} c={x.criterion} />
              ))}
            </ol>
          )}
        </Panel>
      </div>
      <Panel title={t("quality.methodTitle")}>
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          <li>{t("quality.method.sample", { n: SAMPLE_SIZE })}</li>
          <li>{t("quality.method.blind", { n: CALIBRATION_SIZE })}</li>
          <li>{t("quality.method.outcome")}</li>
          <li>{t("quality.method.critical")}</li>
          <li>{t("quality.method.assumption", { pass: PASS_MARK })}</li>
        </ul>
      </Panel>
    </div>
  );
}
function Fix({ c }: { c: Criterion }) {
  const { t } = useI18n();
  return (
    <li className="px-4 py-3 text-sm">
      <span className="font-medium">{t(`quality.criterion.${c}`)}.</span> {t(`quality.fix.${c}`)}
    </li>
  );
}
