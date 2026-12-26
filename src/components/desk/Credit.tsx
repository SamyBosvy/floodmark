import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { CREDIT_REASON_MIN, assess, creditFigures, validUntil, type CreditReview } from "@/lib/desk/credit-log";
import type { MerchantView, Portfolio } from "@/lib/desk/portfolio";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import {
  ACCOUNT_BASES, CREDIT_CONDITIONS, CREDIT_LINES, CREDIT_OUTCOMES, CREDIT_RULES, EQUITY_LINES, MONEY_FIELDS, SEATS, accountsProblem, creditAuthority, drawNumber, quorate, standardReserve,
  type AccountsBasis, type CreditAccounts, type CreditCheck, type CreditCondition, type CreditGrade, type CreditOutcome, type CreditResult, type Level, type Seat,
} from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "./bits";

export const GRADE_LEVEL: Record<CreditGrade, Level> = { strong: "safe", fair: "watch", weak: "act" };
export const OUTCOME_LEVEL: Record<CreditOutcome, Level> = { approved: "safe", deferred: "watch", declined: "act" };

/** What a check found, in figures. */
export function useCheckValue() {
  const { t } = useI18n();
  const f = useFmt();
  return (c: CreditCheck): string => {
    if (c.value === null) return t(`credit.none.${c.key === "runway" ? "runway" : c.key === "equity" ? "equity" : "cash"}`);
    return c.key === "liquidity" ? f.num(c.value, 2) : c.key === "runway" ? (c.value > 60 ? t("credit.monthsOver", { n: 60 }) : t("credit.months", { n: Math.floor(c.value) })) : f.pct(c.value, c.key === "margin" ? 1 : 0);
  };
}
function useCheckRule() {
  const { t } = useI18n();
  const f = useFmt();
  return (k: CreditCheck["key"]): string => {
    const [good, fair] = k === "equity" ? EQUITY_LINES : CREDIT_LINES[k];
    const show = (x: number) => (k === "liquidity" ? f.num(x, 1) : k === "runway" ? t("credit.months", { n: x }) : f.pct(x));
    return t(k === "equity" ? "credit.lineBelow" : "credit.lineAbove", { good: show(good), fair: show(fair) });
  };
}

export function CreditChecks({ result, compact }: { result: CreditResult; compact?: boolean }) {
  const { t } = useI18n();
  const value = useCheckValue();
  const rule = useCheckRule();
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="sr-only">
            <tr>
              <th>{t("credit.check.title")}</th>
              <th>{t("credit.result")}</th>
              <th>{t("common.status")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {result.checks.map((c) => (
              <tr key={c.key}>
                <td className={cn("py-2 pr-3", compact && "py-1")}>
                  {t(`credit.check.${c.key}`)}
                  {compact ? null : <span className="block text-xs text-muted-foreground">{rule(c.key)}</span>}
                </td>
                <td className="num py-1 pr-3 text-right">{value(c)}</td>
                <td className="w-16 py-1 text-right">
                  <Tag level={c.level}>{t(`credit.level.${c.level}`)}</Tag>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.flags.length ? (
        <ul className={cn("space-y-1 border border-watch bg-watch-soft px-3 py-2 text-sm", compact ? "mt-2" : "mt-3")}>
          {result.flags.map((x) => (
            <li key={x}>{t(`credit.flag.${x}`)}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3 print:px-2 print:py-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="num mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

/** Made-up accounts that fit the merchant's own card sales, better or worse with its band. The same merchant always gets the same. */
export function exampleAccounts(v: MerchantView, p: Portfolio): CreditAccounts {
  const fig = creditFigures(v, p.today);
  const r = (salt: string, lo: number, hi: number) => lo + ((drawNumber(`${v.m.name}:${salt}`) % 1000) / 1000) * (hi - lo);
  const round = (x: number) => Math.round(x / 100) * 100;
  const health = { A: 1, B: 0.85, C: 0.55, D: 0.3, E: 0.05 }[v.band];
  const revenue = Math.max(1000, round(fig.cardSalesYear * r("rev", 1.1, 1.5)));
  const currentLiabilities = round(revenue * r("cl", 0.12, 0.2) + fig.ead * 0.5);
  const currentAssets = round(currentLiabilities * (0.6 + health * r("ca", 0.9, 1.3)));
  return {
    yearEnd: `${Number(p.today.slice(0, 4)) - 1}-12-31`,
    basis: v.band === "E" || v.m.legal_form === "sole_trader" ? "management" : r("basis", 0, 1) > 0.5 ? "audited" : "filed",
    revenue,
    netProfit: round(revenue * (health * 0.14 - 0.05 + r("np", -0.02, 0.02))),
    cash: round(currentAssets * r("cash", 0.25, 0.7)),
    currentAssets,
    currentLiabilities,
    equity: round(revenue * (health * 0.35 - 0.06 + r("eq", -0.03, 0.03))),
  };
}

type Text = Record<(typeof MONEY_FIELDS)[number], string>;
const EMPTY: Text = { revenue: "", netProfit: "", cash: "", currentAssets: "", currentLiabilities: "", equity: "" };
const numberOf = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));

/** The analyst's part: the merchant's accounts, what they say, the terms, and why. */
export function CreditForm({ v, p }: { v: MerchantView; p: Portfolio }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const submit = useDeskFn("submitCredit");
  const [text, setText] = useState<Text>(EMPTY);
  const [yearEnd, setYearEnd] = useState("");
  const [basis, setBasis] = useState<AccountsBasis>("filed");
  const [own, setOwn] = useState<string | null>(null);
  const [conditions, setConditions] = useState<CreditCondition[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const figures = creditFigures(v, p.today);
  const accounts = { yearEnd, basis, ...(Object.fromEntries(MONEY_FIELDS.map((k) => [k, numberOf(text[k])])) as Record<(typeof MONEY_FIELDS)[number], number>) };
  const problem = accountsProblem(accounts, p.today);
  const complete = yearEnd !== "" && MONEY_FIELDS.every((k) => text[k].trim() !== "");
  const result = problem ? null : assess(accounts, figures);
  const standard = result ? standardReserve(result.grade, figures, p.thresholds.coverage) : 0;
  const reserve = own === null ? standard : numberOf(own);
  const highest = Math.max(figures.ead, figures.reserveHeld) * 1.5;
  const reserveOk = Number.isFinite(reserve) && reserve >= 0 && reserve <= highest;
  const committee = creditAuthority(figures.ead) === "committee";
  const fill = () => {
    const x = exampleAccounts(v, p);
    setText(Object.fromEntries(MONEY_FIELDS.map((k) => [k, String(x[k])])) as Text);
    setYearEnd(x.yearEnd);
    setBasis(x.basis);
  };
  const save = async () => {
    setBusy(true);
    await act(() => submit({ data: { merchantId: v.m.id, accounts, reserve, conditions, reason } }), { success: t(committee ? "credit.sentCommittee" : "credit.sentLead") });
    setBusy(false);
  };
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Panel
        title={t("credit.accounts")}
        hint={t("credit.accountsHint")}
        actions={
          desk.mode === "demo" ? (
            <Button type="button" variant="outline" size="sm" className="tap" onClick={fill}>
              {t("credit.example")}
            </Button>
          ) : undefined
        }
      >
        <div className="grid gap-x-4 gap-y-3 px-4 py-4 @xs:grid-cols-2">
          <div className="space-y-1.5 @xs:col-span-2">
            <Label htmlFor="credit-year">{t("credit.yearEnd")}</Label>
            <Input id="credit-year" type="date" className="tap" max={p.today} value={yearEnd} onChange={(e) => setYearEnd(e.target.value)} />
          </div>
          <div className="space-y-1.5 @xs:col-span-2">
            <Label htmlFor="credit-basis">{t("credit.basisLabel")}</Label>
            <Select value={basis} onValueChange={(x) => setBasis(x as AccountsBasis)}>
              <SelectTrigger id="credit-basis" className="tap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACCOUNT_BASES.map((x) => (
                  <SelectItem key={x} value={x}>
                    {t(`credit.basis.${x}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {MONEY_FIELDS.map((k) => (
            <div key={k} className="space-y-1.5">
              <Label htmlFor={`credit-${k}`}>{t(`credit.field.${k}`)}</Label>
              <Input id={`credit-${k}`} type="number" step="any" inputMode="decimal" className="tap num" value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} />
              {k === "netProfit" || k === "equity" || k === "currentAssets" ? <p className="text-xs text-muted-foreground">{t(k === "currentAssets" ? "credit.withCash" : "credit.negative")}</p> : null}
            </div>
          ))}
        </div>
      </Panel>
      <div className="space-y-6">
        <Panel title={t("credit.says")} actions={result ? <Tag level={GRADE_LEVEL[result.grade]}>{t(`credit.grade.${result.grade}`)}</Tag> : undefined}>
          <div className="px-4 py-3">{result ? <CreditChecks result={result} /> : <p className="text-sm text-muted-foreground">{t(complete && problem ? `credit.problem.${problem}` : "credit.fillFirst")}</p>}</div>
        </Panel>
        {result ? (
          <Panel title={t("credit.recommend")}>
            <div className="space-y-4 px-4 py-4">
              <p className="text-sm">{t(`credit.terms.${result.grade}`, { amount: f.eur(standard), held: f.eur(figures.reserveHeld) })}</p>
              <div className="space-y-1.5">
                <Label htmlFor="credit-reserve">{t("credit.reserveAsk")}</Label>
                <Input id="credit-reserve" type="number" min={0} className="tap num w-48" value={own ?? String(standard)} onChange={(e) => setOwn(e.target.value)} />
                {reserveOk && reserve < standard ? <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">{t("credit.below", { gap: f.eur(standard - reserve) })}</p> : null}
                {reserveOk ? <p className="text-xs text-muted-foreground">{t("credit.leftOpen", { left: f.eur(Math.max(0, figures.ead - reserve)) })}</p> : <p className="text-xs text-act">{t("credit.reserveRange", { max: f.eur(highest) })}</p>}
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t("credit.conditions")}</legend>
                {CREDIT_CONDITIONS.map((c) => (
                  <div key={c} className="flex items-start gap-2">
                    <Checkbox id={`condition-${c}`} className="mt-0.5" checked={conditions.includes(c)} onCheckedChange={(on) => setConditions(on ? [...conditions, c] : conditions.filter((x) => x !== c))} />
                    <Label htmlFor={`condition-${c}`} className="font-normal leading-snug">
                      {t(`credit.condition.${c}`)}
                    </Label>
                  </div>
                ))}
              </fieldset>
              <div className="space-y-1.5">
                <Label htmlFor="credit-reason">{t("credit.why")}</Label>
                <Textarea id="credit-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
                <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: CREDIT_REASON_MIN })}</p>
              </div>
              <Button type="button" className="tap" disabled={busy || !reserveOk || reason.trim().length < CREDIT_REASON_MIN} onClick={save}>
                {t(committee ? "credit.sendCommittee" : "credit.sendLead")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("credit.permanent")}</p>
            </div>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

/** The other person's part: a lead decides, or records what the committee decided. */
export function CreditDecision({ r }: { r: CreditReview }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const act = useDeskAction();
  const decide = useDeskFn("decideCredit");
  const committee = creditAuthority(r.figures.ead) === "committee";
  const [seats, setSeats] = useState<Seat[]>(committee ? ["risk"] : []);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!can.review || r.byId === desk.userId) return <p className="text-sm">{t(can.review ? "credit.ownReview" : committee ? "credit.waitCommittee" : "credit.waitLead")}</p>;
  const ready = reason.trim().length >= CREDIT_REASON_MIN && (!committee || quorate(seats));
  const save = async (outcome: CreditOutcome) => {
    setBusy(true);
    await act(() => decide({ data: { reviewId: r.id, outcome, seats, reason } }), { success: t("credit.decided") });
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      {committee ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("credit.present")}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {SEATS.map((s) => (
              <div key={s} className="flex items-center gap-2">
                <Checkbox id={`seat-${s}`} checked={seats.includes(s)} onCheckedChange={(on) => setSeats(on ? [...seats, s] : seats.filter((x) => x !== s))} />
                <Label htmlFor={`seat-${s}`} className="font-normal">
                  {t(`credit.seat.${s}`)}
                </Label>
              </div>
            ))}
          </div>
          <p className={cn("text-xs", quorate(seats) ? "text-muted-foreground" : "text-act")}>{t("credit.quorum", { n: CREDIT_RULES.quorum })}</p>
        </fieldset>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="credit-decision">{t(committee ? "credit.minutes" : "credit.decisionWhy")}</Label>
        <Textarea id="credit-decision" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-xs text-muted-foreground">{t("credit.whyHint", { n: CREDIT_REASON_MIN })}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {CREDIT_OUTCOMES.map((o) => (
          <Button key={o} type="button" variant={o === "approved" ? "default" : "outline"} className="tap" disabled={busy || !ready} onClick={() => save(o)}>
            {t(`credit.do.${o}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** A review on record: what was asked, what was decided, and the step that carries it out. */
export function CreditOnRecord({ r, v, p }: { r: CreditReview; v: MerchantView; p: Portfolio }) {
  const can = permissions(useDesk());
  const { t } = useI18n();
  const f = useFmt();
  const until = validUntil(r);
  const d = r.decision;
  const held = Math.round(v.exposure.reserveHeld);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Panel
        title={t("credit.reviewOf", { date: f.date(r.at) })}
        hint={t("credit.reviewBy", { name: r.by })}
        actions={
          <Button asChild variant="outline" size="sm" className="tap">
            <Link to="/credit-memo/$reviewId" params={{ reviewId: r.id }}>
              {t("credit.openMemo")}
            </Link>
          </Button>
        }
      >
        <div className="space-y-3 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            {t("credit.says")} <Tag level={GRADE_LEVEL[r.grade]}>{t(`credit.grade.${r.grade}`)}</Tag>
          </p>
          <CreditChecks result={assess(r.accounts, r.figures)} />
        </div>
      </Panel>
      <Panel title={d ? t("credit.decision") : t(creditAuthority(r.figures.ead) === "committee" ? "credit.forCommittee" : "credit.forLead")} actions={d ? <Tag level={OUTCOME_LEVEL[d.outcome]}>{t(`credit.outcome.${d.outcome}`)}</Tag> : undefined}>
        <div className="space-y-4 px-4 py-4 text-sm">
          <div>
            <p className="font-medium">{t("credit.asked", { reserve: f.eur(r.reserve) })}</p>
            {r.reserve < r.standard ? <p className="mt-1 text-act">{t("credit.below", { gap: f.eur(r.standard - r.reserve) })}</p> : null}
            {r.conditions.length ? (
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {r.conditions.map((c) => (
                  <li key={c}>{t(`credit.condition.${c}`)}</li>
                ))}
              </ul>
            ) : null}
            <p className="mt-2">{r.reason}</p>
          </div>
          <div className="border-t pt-4">
            {d ? (
              <>
                <p>{d.reason}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t(d.seats.length ? "credit.byCommittee" : "credit.byLead", { name: d.by, date: f.date(d.at), seats: d.seats.map((s) => t(`credit.seat.${s}`)).join(", ") })}
                </p>
                {until ? <p className="mt-2">{t("credit.validUntil", { date: f.date(until) })}</p> : null}
                {d.outcome === "approved" && can.propose && v.m.status === "active" && held < r.reserve ? (
                  <div className="mt-3 space-y-2">
                    <p>{t("credit.nextReserve", { held: f.eur(held) })}</p>
                    <Button asChild className="tap">
                      <Link to="/propose" search={{ merchant: v.m.id, option: "fixed", amount: r.reserve }}>
                        {t("credit.proposeReserve", { amount: f.eur(r.reserve) })}
                      </Link>
                    </Button>
                  </div>
                ) : null}
                {d.outcome === "declined" && can.propose && v.m.status === "active" ? (
                  <Button asChild variant="outline" className="tap mt-3">
                    <Link to="/closures" search={{ m: v.m.id }}>
                      {t("closure.planTitle")}
                    </Link>
                  </Button>
                ) : null}
              </>
            ) : (
              <CreditDecision r={r} />
            )}
          </div>
          {r.figures.on !== p.today ? <p className="text-xs text-muted-foreground">{t("credit.figuresOf", { date: f.date(r.figures.on) })}</p> : null}
        </div>
      </Panel>
    </div>
  );
}
