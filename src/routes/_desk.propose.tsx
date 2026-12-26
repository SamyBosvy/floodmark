import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BandTag, Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { BlockList, BuildUp, DraftCard } from "@/components/desk/parts";
import { CHOICES } from "@/components/desk/Shock";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { draftNotice, useDeskFn } from "@/lib/desk/actions";
import { en } from "@/i18n/en";
import { draftSources } from "@/lib/desk/figures";
import { fitsCalculator } from "@/lib/desk/memo";
import { decisionsQuery, draftsQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DecisionKind, ProposalJson } from "@/lib/desk/types";
import { SOURCE_FIELDS, checkDecision, proposalEffect, snapshotAgeDays, startingReserve, type Block, type Proposal } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/propose")({
  validateSearch: z.object({ merchant: z.string().optional(), decision: z.string().optional(), option: z.string().optional(), amount: z.number().optional().catch(undefined), scenario: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.calc.title} · ${en.app.name}` }, { name: "description", content: en.calc.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery, evidenceQuery, draftsQuery]),
  component: ProposePage,
});

const OPTIONS = ["fixed", "rolling", "payout_delay", "limit", "close_account"] as const;
type Option = (typeof OPTIONS)[number];
const FIELDS = new Set(SOURCE_FIELDS);
const numberOr = (s: string, fallback: number) => {
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** The fields are filled in once, when the form opens. A new key opens a fresh form, so nothing carries over from one merchant to the next. */
function ProposePage() {
  const { decision, merchant } = Route.useSearch();
  return <ProposeForm key={decision ?? merchant ?? "none"} />;
}

function ProposeForm() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td, locale } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const save = useDeskFn("saveDecision");
  const submit = useDeskFn("submitDecision");
  const makeDraft = useDeskFn("generateDraft");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(desk.workspaceId));
  const { data: drafts } = useSuspenseQuery(draftsQuery(desk.workspaceId));

  const existing = search.decision ? decisions.find((d) => d.id === search.decision && fitsCalculator(d.proposal) && (d.status === "Draft" || d.status === "Returned")) : undefined;
  const merchantId = existing?.merchant_id ?? search.merchant;
  const v = merchantId ? p.merchants.find((x) => x.m.id === merchantId) : undefined;
  const ep = existing?.proposal;
  const startOption: Option =
    ep && "type" in ep ? ep.type : ep && "monthlySalesLimit" in ep ? "limit" : ep && "days" in ep ? "payout_delay" : ep && "action" in ep && ep.action === "close_account" ? "close_account" : OPTIONS.includes(search.option as Option) ? (search.option as Option) : "fixed";
  const target = v ? Math.round(v.exposure.targetReserve / 100) * 100 : 0;

  const [option, setOption] = useState<Option>(startOption);
  const [amount, setAmount] = useState(String(ep && "type" in ep && ep.type === "fixed" ? ep.amount : (search.amount ?? (v ? startingReserve(v.exposure) : 0))));
  const [percentage, setPercentage] = useState(String(ep && "type" in ep && ep.type === "rolling" ? Math.round(ep.percentage * 10000) / 100 : 10));
  const [daysHeld, setDaysHeld] = useState(String(ep && "type" in ep && ep.type === "rolling" ? ep.daysHeld : 90));
  const [delay, setDelay] = useState(String(ep && "days" in ep ? ep.days : 7));
  const [limit, setLimit] = useState(String(ep && "monthlySalesLimit" in ep ? ep.monthlySalesLimit : v ? Math.round((v.inputs.avgDailyOnlineSales30 * 30 * 0.7) / 500) * 500 : 0));
  const [reason, setReason] = useState(existing?.reason ?? "");
  const [picked, setPicked] = useState<string[]>(existing?.evidence_ids ?? []);
  const [draftId, setDraftId] = useState<string | undefined>(existing?.ai_draft_id ?? undefined);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [busy, setBusy] = useState(false);

  const proposal: Proposal | null = useMemo(() => {
    if (option === "fixed") return { kind: "fixed", amount: numberOr(amount, 0) };
    if (option === "rolling") return { kind: "rolling", percentage: Math.min(100, numberOr(percentage, 0)) / 100, daysHeld: Math.round(numberOr(daysHeld, 0)) };
    if (option === "payout_delay") return { kind: "payout_delay", days: Math.round(numberOr(delay, 0)) };
    if (option === "limit") return { kind: "limit", monthlySalesLimit: numberOr(limit, 0) };
    return null;
  }, [option, amount, percentage, daysHeld, delay, limit]);

  if (!can.propose) {
    return (
      <>
        <PageHeader title={t("calc.title")} lead={t("calc.lead")} />
        <Panel>
          <Empty>{t("decisions.cannotPropose")}</Empty>
        </Panel>
      </>
    );
  }

  const chooser = (
    <div className="max-w-md space-y-1.5">
      <Label htmlFor="calc-merchant">{t("calc.chooseMerchant")}</Label>
      <Select value={merchantId ?? ""} onValueChange={(id) => navigate({ to: ".", search: { merchant: id } })} disabled={Boolean(existing)}>
        <SelectTrigger id="calc-merchant" className="tap bg-card">
          <SelectValue placeholder={t("calc.chooseMerchant")} />
        </SelectTrigger>
        <SelectContent>
          {[...p.active]
            .sort((a, b) => b.exposure.uncovered - a.exposure.uncovered)
            .map((x) => (
              <SelectItem key={x.m.id} value={x.m.id}>
                {x.m.name} · {f.eur(x.exposure.uncovered)}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
  if (!v) {
    return (
      <>
        <PageHeader title={t("calc.title")} lead={t("calc.lead")} />
        {chooser}
      </>
    );
  }

  const effect = proposal ? proposalEffect(v.inputs, v.payout, proposal, p.thresholds) : null;
  const merchantEvidence = evidence.filter((e) => e.merchant_id === v.m.id);
  const refs = new Set(merchantEvidence.map((e) => e.ref));
  const choices = merchantEvidence.filter((e) => e.dispute_id === null || picked.includes(e.ref)).slice(-10).reverse();
  const draft = draftId ? drafts.find((d) => d.id === draftId) : undefined;
  const soleTrader = v.m.legal_form === "sole_trader";
  const kind: DecisionKind = option === "fixed" || option === "rolling" ? "reserve" : option;
  const json: ProposalJson =
    proposal?.kind === "fixed" ? { type: "fixed", amount: proposal.amount }
    : proposal?.kind === "rolling" ? { type: "rolling", percentage: proposal.percentage, daysHeld: proposal.daysHeld }
    : proposal?.kind === "payout_delay" ? { days: proposal.days }
    : proposal?.kind === "limit" ? { monthlySalesLimit: proposal.monthlySalesLimit }
    : { action: "close_account" };
  const valid = proposal?.kind === "rolling" ? proposal.daysHeld >= 1 && proposal.daysHeld <= 365 && proposal.percentage > 0
    : proposal?.kind === "payout_delay" ? proposal.days >= 1 && proposal.days <= 90
    // An empty field is not a zero: zero has to be typed.
    : proposal?.kind === "fixed" ? amount.trim() !== ""
    : proposal?.kind === "limit" ? limit.trim() !== ""
    : true;
  // What the server will check on submit, shown before the click. Saving refreshes the snapshot to today.
  const draftText = draft && draft.status !== "rejected" ? (draft.edited_text ?? draft.text) : null;
  const precheck = checkDecision({ phase: "submit", snapshotDate: p.today, today: p.today, makerId: "me", isSoleTrader: soleTrader, humanReason: reason, draftText, draftSnapshotDate: draft?.snapshot_date ?? null, draftFigures: draft ? draftSources(draft, merchantEvidence, p.thresholds, json) : undefined, validEvidenceIds: refs, validFields: FIELDS, citedEvidenceIds: picked }, p.thresholds);
  const staleExisting = existing ? checkDecision({ phase: "submit", snapshotDate: existing.snapshot_date, today: p.today, makerId: "me", isSoleTrader: false, humanReason: "placeholder reason", validEvidenceIds: refs }, p.thresholds).filter((b) => b.code === "stale_snapshot") : [];

  // An old draft brings two old things with it: the amount and the AI memo. Both are shown against today's figures.
  const memoAge = draft && draft.status !== "rejected" ? snapshotAgeDays(draft.snapshot_date, p.today) : 0;
  const oldMemo = memoAge > p.thresholds.snapshotMaxAgeDays;
  const then = (key: string) => (typeof existing?.snapshot?.[key] === "number" ? (existing.snapshot[key] as number) : null);
  const newAmount = startingReserve(v.exposure);
  const oldAmount = option === "fixed" && staleExisting.length > 0 && numberOr(amount, 0) !== newAmount;
  const update = () => {
    if (oldAmount) setAmount(String(newAmount));
    if (oldMemo) setDraftId(undefined);
    setBlocks([]);
  };

  const payload = () => ({ ...(existing ? { id: existing.id } : {}), merchantId: v.m.id, kind, proposal: json, evidenceIds: picked, reason, ...(draftId ? { aiDraftId: draftId } : {}) });
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setBlocks([]);
    await fn();
    setBusy(false);
  };
  const onSave = () =>
    run(async () => {
      const saved = await act(() => save({ data: payload() }), { success: (r) => t("decisions.savedDraft", { ref: r.ref }) });
      if (saved) navigate({ to: "/decisions", search: { id: saved.id, tab: "mine" } });
    });
  const onSubmit = () =>
    run(async () => {
      const saved = await act(() => save({ data: payload() }), { onBlocked: setBlocks });
      if (!saved) return;
      const done = await act(() => submit({ data: { id: saved.id } }), { success: t("decisions.submittedOk"), onBlocked: setBlocks });
      navigate({ to: "/decisions", search: { id: saved.id, tab: done ? "all" : "mine" } });
    });
  const onDraft = () =>
    run(async () => {
      const made = await act(() => makeDraft({ data: { kind: "decision_memo", merchantId: v.m.id, proposal: json, locale } }), { success: (r) => t(draftNotice(r.source)) });
      if (made) setDraftId(made.id);
    });

  const field = (id: string, label: string, value: string, set: (s: string) => void, suffix: string, step: number) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" inputMode="decimal" min={0} step={step} value={value} onChange={(e) => set(e.target.value)} className="tap num w-40" />
        <span className="text-sm text-muted-foreground">{suffix}</span>
      </div>
    </div>
  );
  const rowsOut = effect
    ? ([
        ["term.reserve", effect.before.reserveHeld, effect.after.reserveHeld],
        ["term.uncovered", effect.before.uncovered, effect.after.uncovered],
        ["term.expectedLoss", effect.before.expectedLoss, effect.after.expectedLoss],
        ["term.dailyPayout", effect.dailyPayoutBefore, effect.dailyPayoutAfter],
      ] as const)
    : [];

  return (
    <>
      <PageHeader title={t("calc.title")} lead={t("calc.lead")} />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        {chooser}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <BandTag band={v.band} />
          <Tag>{td(`legalForm.${v.m.legal_form}`)}</Tag>
          <span className="text-muted-foreground">{t("calc.snapshotDate", { date: f.date(p.today) })}</span>
        </div>
      </div>
      {existing ? (
        <div className="mb-4 space-y-3 border bg-muted px-4 py-3 text-sm">
          <p>
            <span className="num font-medium">{existing.ref}</span> · {t("decisions.snapshot", { date: f.date(existing.snapshot_date), age: f.days(Math.max(0, snapshotAgeDays(existing.snapshot_date, p.today))) })}
            {staleExisting.length ? ` · ${t("decisions.refreshed")}` : ""}
          </p>
          {staleExisting.length ? (
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
              {(
                [
                  ["term.ead", then("ead"), v.exposure.ead],
                  ["term.targetReserve", then("targetReserve"), v.exposure.targetReserve],
                ] as const
              ).map(([k, a, b]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{t(k)}</dt>
                  <dd className="num font-medium">{a === null ? f.eur(b) : t("calc.thenNow", { then: f.eur(a), now: f.eur(b) })}</dd>
                </div>
              ))}
              {option === "fixed" ? (
                <div>
                  <dt className="text-xs text-muted-foreground">{t("calc.amount")}</dt>
                  <dd className="num font-medium">{f.eur(numberOr(amount, 0))}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
          {oldAmount || oldMemo ? (
            <>
              <p>{[oldAmount ? t("calc.oldAmount", { amount: f.eur(numberOr(amount, 0)) }) : "", oldMemo ? t("calc.oldMemo", { age: f.days(memoAge) }) : ""].filter(Boolean).join(" ")}</p>
              <Button type="button" className="tap h-auto whitespace-normal text-left" onClick={update}>
                {oldAmount && oldMemo ? t("calc.updateBoth", { amount: f.eur(newAmount) }) : oldAmount ? t("calc.updateAmount", { amount: f.eur(newAmount) }) : t("calc.updateMemo")}
              </Button>
            </>
          ) : staleExisting.length ? (
            <p>{t("calc.upToDate")}</p>
          ) : null}
        </div>
      ) : null}
      {search.scenario && CHOICES.some((c) => c === search.scenario) ? <p className="mb-4 border bg-muted px-4 py-2 text-sm">{t("calc.fromDrill", { scenario: td(`drill.scenarios.${search.scenario}`) })}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t("calc.option")}>
          <div className="space-y-4 px-4 py-4">
            <div role="radiogroup" aria-label={t("calc.option")} className="flex flex-wrap gap-2">
              {OPTIONS.map((o) => (
                <button key={o} type="button" role="radio" aria-checked={option === o} onClick={() => setOption(o)} className={cn("tap border px-3 text-sm font-medium", option === o ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
                  {t(`calc.options.${o}`)}
                </button>
              ))}
            </div>
            {option === "fixed" ? (
              <>
                {field("calc-amount", t("calc.amount"), amount, setAmount, "EUR", 500)}
                <Button type="button" variant="outline" className="tap" onClick={() => setAmount(String(target))}>
                  {t("calc.useTarget", { amount: f.eur(target) })}
                </Button>
              </>
            ) : null}
            {option === "rolling" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {field("calc-pct", t("calc.percentage"), percentage, setPercentage, "%", 1)}
                {field("calc-days", t("calc.daysHeld"), daysHeld, setDaysHeld, t("common.days", { n: "" }).trim(), 1)}
              </div>
            ) : null}
            {option === "payout_delay" ? field("calc-delay", t("calc.delayDays"), delay, setDelay, t("common.days", { n: "" }).trim(), 1) : null}
            {option === "limit" ? field("calc-limit", t("calc.monthlyLimit"), limit, setLimit, "EUR", 500) : null}
            <p className="text-sm text-muted-foreground">
              {proposal?.kind === "rolling" ? t("calc.rollingNote", { days: proposal.daysHeld, pct: f.share(proposal.percentage) }) : null}
              {effect && (proposal?.kind === "fixed" || proposal?.kind === "payout_delay") ? t("calc.oneOff", { amount: f.eur(effect.oneOffHeld), days: f.num(effect.daysOfPayoutsHeld, 1) }) : null}
              {proposal?.kind === "limit" ? t("calc.limitNote", { daily: f.eur(proposal.monthlySalesLimit / 30) }) : null}
              {option === "close_account" ? (
                <>
                  {t("calc.closeNote")}{" "}
                  <Link to="/closures" search={{ m: v.m.id }} className="font-medium text-foreground underline underline-offset-4">
                    {t("closure.planFirst")}
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        </Panel>

        <Panel title={`${t("calc.before")} / ${t("calc.after")}`} hint={v.m.name}>
          {effect ? (
            <div aria-live="polite">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium" />
                      <th className="px-4 py-2 text-right font-medium">{t("calc.before")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t(effect.buildDays > 0 ? "calc.afterFull" : "calc.after")}</th>
                      <th className="hidden px-4 py-2 text-right font-medium @lg:table-cell">{t("calc.change")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rowsOut.map(([k, a, b]) => (
                      <tr key={k}>
                        <td className="px-4 py-2.5">{t(k)}</td>
                        <td className="num whitespace-nowrap px-4 py-2.5 text-right text-muted-foreground">{f.eur(a)}</td>
                        <td className="num whitespace-nowrap px-4 py-2.5 text-right text-base font-medium">{f.eur(b)}</td>
                        <td className="num hidden whitespace-nowrap px-4 py-2.5 text-right @lg:table-cell">{b - a === 0 ? "–" : `${b - a > 0 ? "+" : "−"}${f.eur(Math.abs(b - a))}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t px-4 py-3 text-sm">
                {effect.after.uncovered > 0 ? t("merchant.coverLine", { uncovered: f.eur(effect.after.uncovered), share: f.pct(effect.after.coveredShare) }) : t("merchant.fullyCovered")}
              </p>
              <BuildUp effect={effect} today={p.today} />
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                {t("term.targetReserve")} {f.eur(v.exposure.targetReserve)} · {t("term.pd")} {f.pct(v.exposure.pd, 1)} · {t("common.pdNote")}
              </p>
            </div>
          ) : (
            <p className="px-4 py-4 text-sm">{t("calc.closeNote")}</p>
          )}
        </Panel>

        <Panel title={t("calc.reasonLabel")}>
          <div className="space-y-4 px-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="calc-reason">{t("calc.reasonLabel")}</Label>
              <Textarea id="calc-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={2000} placeholder={t("calc.reasonPlaceholder")} />
              {soleTrader ? <p className="text-xs font-medium">{t("calc.reasonSoleTrader")}</p> : null}
            </div>
            <fieldset>
              <legend className="text-sm font-medium">{t("calc.evidenceLabel")}</legend>
              <p className="text-xs text-muted-foreground">{t("calc.evidenceHint")}</p>
              {choices.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">{t("common.none")}</p>
              ) : (
                <ul className="mt-2 divide-y border">
                  {choices.map((e) => (
                    <li key={e.id}>
                      <label className="tap grid cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2 px-3 py-2 text-sm hover:bg-accent">
                        <Checkbox checked={picked.includes(e.ref)} onCheckedChange={(c) => setPicked((cur) => (c ? [...cur, e.ref] : cur.filter((x) => x !== e.ref)))} className="mt-0.5" />
                        <span className="min-w-0">
                          <span className="num text-xs font-medium">{e.ref}</span> <span className="text-xs text-muted-foreground">· {f.date(e.dated_on)}</span>
                          <span className="block">{e.text}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          </div>
        </Panel>

        <Panel title={t("ai.kind.decision_memo")} hint={t("ai.humanDecides")}>
          <div className="space-y-3 px-4 py-4">
            {draft ? <DraftCard draft={draft} evidenceRefs={refs} proposal={json} /> : <p className="text-sm text-muted-foreground">{t("ai.none")}</p>}
            <Button type="button" variant="outline" className="tap" disabled={busy} onClick={onDraft}>
              {busy ? t("ai.generating") : t("calc.draftMemo")}
            </Button>
          </div>
        </Panel>
      </div>

      <div className="mt-6 space-y-3">
        <BlockList blocks={blocks.length ? blocks : precheck} title={blocks.length ? "block.title" : "block.titleWould"} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="tap" disabled={busy || !valid} onClick={onSubmit}>
            {t("decisions.submit")}
          </Button>
          <Button type="button" variant="outline" className="tap" disabled={busy || !valid} onClick={onSave}>
            {t("decisions.saveDraft")}
          </Button>
          <Button asChild variant="ghost" className="tap">
            <Link to="/decisions">{t("common.cancel")}</Link>
          </Button>
        </div>
      </div>
    </>
  );
}
