import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { AuditTimeline } from "@/components/desk/AuditTimeline";
import { LossGroup } from "@/components/desk/LossGroup";
import { BlockList, BuildUp, DecisionStatusTag, DraftCard, decisionAgeDays, useProposalText } from "@/components/desk/parts";
import { useDesktop } from "@/hooks/use-desktop";
import { useRowKeys } from "@/hooks/use-row-keys";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { draftNotice, useDeskFn } from "@/lib/desk/actions";
import { en } from "@/i18n/en";
import type { Portfolio } from "@/lib/desk/portfolio";
import { fitsCalculator, toProposal } from "@/lib/desk/memo";
import { draftSources } from "@/lib/desk/figures";
import { auditQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { makerOf, permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DecisionRow } from "@/lib/desk/types";
import { SOURCE_FIELDS, checkDecision, proposalEffect, type Block } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/decisions")({
  validateSearch: z.object({ tab: z.string().optional(), id: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.decisions.title} · ${en.app.name}` }, { name: "description", content: en.decisions.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery, disputesQuery, evidenceQuery, draftsQuery, auditQuery]),
  component: DecisionsPage,
});

const FIELDS = new Set(SOURCE_FIELDS);
type Tab = "review" | "mine" | "all";

function DecisionsPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const text = useProposalText();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const names = new Map(p.merchants.map((v) => [v.m.id, v.m.name]));
  const tab: Tab = search.tab === "review" || search.tab === "mine" || search.tab === "all" ? search.tab : can.review ? "review" : "all";
  const rows = decisions.filter((d) => (tab === "review" ? d.status === "Submitted" : tab === "mine" ? d.status === "Draft" || d.status === "Returned" : true));
  const desktop = useDesktop();
  const { data: disputes } = useSuspenseQuery(disputesQuery(desk.workspaceId));
  const act = useDeskAction();
  const approveLosses = useDeskFn("approveLosses");
  // Small losses proposed by someone else can be approved together. One on its own is reviewed like any decision.
  const waiting = tab === "review" && can.review ? rows.filter((d) => "action" in d.proposal && d.proposal.action === "accept_loss" && makerOf(desk, d) !== desk.userId) : [];
  const selected = search.id ? decisions.find((d) => d.id === search.id) : desktop ? rows[0] : undefined;

  useRowKeys(rows.map((d) => d.id), selected?.id, (id) => navigate({ to: ".", search: (prev) => ({ ...prev, id }), replace: true, resetScroll: false }));

  return (
    <>
      <PageHeader
        title={t("decisions.title")}
        lead={t("decisions.lead")}
        actions={
          can.propose ? (
            <Button asChild className="tap">
              <Link to="/propose">{t("decisions.new")}</Link>
            </Button>
          ) : undefined
        }
      />
      <div role="tablist" className="mb-4 inline-flex border">
        {(["review", "mine", "all"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => navigate({ to: ".", search: { tab: k }, replace: true })}
            className={cn("tap px-3 text-sm font-medium", tab === k ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
          >
            {t(`decisions.tabs.${k}`)}
            <span className="num ml-1.5 text-xs">{decisions.filter((d) => (k === "review" ? d.status === "Submitted" : k === "mine" ? d.status === "Draft" || d.status === "Returned" : true)).length}</span>
          </button>
        ))}
      </div>
      {waiting.length > 1 ? (
        <details className="mb-4 border border-watch bg-watch-soft">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{t("losses.waiting", { n: waiting.length })}</summary>
          <LossGroup
            kind="approve"
            losses={waiting.map((d) => {
              const dispute = disputes.find((x) => x.id === d.dispute_id);
              return { id: d.id, ref: d.ref, merchant: names.get(d.merchant_id) ?? "", detail: `${dispute ? `${dispute.ref} · ${td(`disputeReason.${dispute.reason}`)}` : ""} · ${d.maker_name}`, amount: dispute?.amount ?? 0 };
            })}
            onSend={async (ids, reason) => {
              const res = await act(() => approveLosses({ data: { ids, reason } }));
              if (!res) return false;
              if (res.done.length) toast.success(t("losses.approve.done", { n: res.done.length }));
              if (res.failed) toast.error(t("losses.failed", { n: res.failed }));
              return res.failed === 0;
            }}
          />
        </details>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)] xl:grid-cols-[28rem_minmax(0,1fr)] 2xl:grid-cols-[32rem_minmax(0,1fr)]">
        <Panel className={cn("min-w-0 self-start lg:sticky lg:overflow-y-auto", desk.mode === "demo" ? "lg:top-11 lg:max-h-[calc(100dvh-3.75rem)]" : "lg:top-4 lg:max-h-[calc(100dvh-2rem)]", selected && "hidden lg:block")}>
          {rows.length === 0 ? (
            <Empty>{t("decisions.none")}</Empty>
          ) : (
            <ul className="divide-y">
              {rows.map((d) => (
                <li key={d.id} data-row={d.id}>
                  <Link
                    to="/decisions"
                    search={(prev) => ({ ...prev, id: d.id })}
                    className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-l-2 border-transparent px-4 py-2.5 hover:bg-accent", selected?.id === d.id && "border-primary bg-accent")}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{names.get(d.merchant_id)}</span>
                      <span className="block truncate text-sm">{text(d.proposal)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        <span className="num">{d.ref}</span> · {td(`decisionKind.${d.kind}`)} · {d.maker_name} · {f.date(d.created_at)}
                      </span>
                    </span>
                    <DecisionStatusTag status={d.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <div className="min-w-0">
          {selected ? (
            <>
              <Link to="/decisions" search={(prev) => ({ ...prev, id: undefined })} className="mb-3 inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline lg:hidden">
                ← {t("decisions.title")}
              </Link>
              <DecisionDetail key={selected.id} d={selected} p={p} />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

function DecisionDetail({ d, p }: { d: DecisionRow; p: Portfolio }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td, locale } = useI18n();
  const f = useFmt();
  const text = useProposalText();
  const act = useDeskAction();
  const submit = useDeskFn("submitDecision");
  const review = useDeskFn("reviewDecision");
  const makeDraft = useDeskFn("generateDraft");
  const { data: evidence } = useSuspenseQuery(evidenceQuery(desk.workspaceId));
  const { data: drafts } = useSuspenseQuery(draftsQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverBlocks, setServerBlocks] = useState<Block[]>([]);

  const v = p.merchants.find((x) => x.m.id === d.merchant_id);
  const merchantEvidence = evidence.filter((e) => e.merchant_id === d.merchant_id);
  const refs = new Set(merchantEvidence.map((e) => e.ref));
  const draft = d.ai_draft_id ? drafts.find((x) => x.id === d.ai_draft_id) : undefined;
  const notice = drafts.find((x) => x.merchant_id === d.merchant_id && x.kind === "merchant_notice" && x.status !== "rejected");
  const age = decisionAgeDays(d, p.today);
  const stale = age > p.thresholds.snapshotMaxAgeDays;
  const editable = d.status === "Draft" || d.status === "Returned";
  const me = desk.userId ?? "";
  const draftText = draft && draft.status !== "rejected" ? (draft.edited_text ?? draft.text) : null;
  const draftFigures = draft ? draftSources(draft, merchantEvidence, p.thresholds, d.proposal) : undefined;
  // The same rules the server applies, run here so the screen can say what would be refused and why.
  const precheck = editable
    ? checkDecision({ phase: "submit", snapshotDate: d.snapshot_date, today: p.today, makerId: me, isSoleTrader: v?.m.legal_form === "sole_trader", humanReason: d.reason, draftText, draftSnapshotDate: draft?.snapshot_date ?? null, draftFigures, validEvidenceIds: refs, validFields: FIELDS, citedEvidenceIds: d.evidence_ids }, p.thresholds)
    : d.status === "Submitted" && can.review
      ? checkDecision({ phase: "approve", snapshotDate: d.snapshot_date, today: p.today, makerId: makerOf(desk, d), checkerId: me, isSoleTrader: v?.m.legal_form === "sole_trader", humanReason: d.reason, reviewReason: "pending", draftText, draftSnapshotDate: draft?.snapshot_date ?? null, draftFigures, validEvidenceIds: refs, validFields: FIELDS, citedEvidenceIds: d.evidence_ids }, p.thresholds)
      : [];
  const proposal = toProposal(d.proposal);
  const effect = v && proposal && d.status !== "Approved" && d.status !== "Rejected" ? proposalEffect(v.inputs, v.payout, proposal, p.thresholds) : null;
  const trail = audit.filter((a) => a.entity_id === d.ref).reverse();

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setServerBlocks([]);
    await fn();
    setBusy(false);
  };

  return (
    <Panel title={t("decisions.detail", { ref: d.ref })} hint={`${td(`decisionKind.${d.kind}`)} · ${f.date(d.created_at)}`} actions={<DecisionStatusTag status={d.status} />}>
      <div className="space-y-5 px-4 py-4">
        <div>
          <Link to="/memo/$decisionId" params={{ decisionId: d.id }} className="tap float-right inline-flex items-center gap-2 border px-3 text-sm font-medium hover:bg-accent">
            <FileText className="size-4" aria-hidden="true" />
            {t("memo.open")}
          </Link>
          {v ? (
            <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="text-base font-semibold underline underline-offset-4">
              {v.m.name}
            </Link>
          ) : null}
          {v ? (
            <p className="text-xs text-muted-foreground">
              {td(`sector.${v.m.sector}`)} · {td(`legalForm.${v.m.legal_form}`)} · {t(`band.${v.band}`)}
            </p>
          ) : null}
        </div>
        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.proposal")}</h3>
          <p className="mt-1 text-base font-medium">{text(d.proposal)}</p>
        </section>

        {effect ? (
          <div className="border" data-tour="effect">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium" />
                  <th className="px-3 py-2 text-right font-medium">{t("calc.before")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t(effect.buildDays > 0 ? "calc.afterFull" : "calc.after")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(
                  [
                    ["term.reserve", effect.before.reserveHeld, effect.after.reserveHeld],
                    ["term.uncovered", effect.before.uncovered, effect.after.uncovered],
                    ["term.expectedLoss", effect.before.expectedLoss, effect.after.expectedLoss],
                    ["term.dailyPayout", effect.dailyPayoutBefore, effect.dailyPayoutAfter],
                  ] as const
                ).map(([k, a, b]) => (
                  <tr key={k}>
                    <td className="px-3 py-2">{t(k)}</td>
                    <td className="num px-3 py-2 text-right">{f.eur(a)}</td>
                    <td className="num px-3 py-2 text-right font-medium">{f.eur(b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <BuildUp effect={effect} today={p.today} />
          </div>
        ) : null}

        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.humanReason")}</h3>
          <p className={cn("mt-1 text-sm", !d.reason && "text-muted-foreground")}>{d.reason ?? t("decisions.noReason")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{d.maker_name}</p>
        </section>

        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.evidence")}</h3>
          {d.evidence_ids.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">{t("common.none")}</p>
          ) : (
            <ul className="mt-1 space-y-1.5">
              {d.evidence_ids.map((ref) => {
                const e = merchantEvidence.find((x) => x.ref === ref);
                return (
                  <li key={ref} className="border-l-2 pl-3 text-sm">
                    <span className="num text-xs font-medium">{ref}</span>
                    {e ? <span className="text-xs text-muted-foreground"> · {f.date(e.dated_on)}</span> : null}
                    <span className="block">{e?.text ?? t("ai.unknownCitation")}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t("decisions.snapshot", { date: f.date(d.snapshot_date), age: f.days(age) })}</span>
          {d.status !== "Approved" && d.status !== "Rejected" ? <Tag level={stale ? "act" : "safe"}>{t(stale ? "decisions.snapshotStale" : "decisions.snapshotFresh")}</Tag> : null}
        </p>

        {draft ? (
          <section>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.attachedDraft")}</h3>
            <DraftCard draft={draft} evidenceRefs={refs} proposal={d.proposal} />
          </section>
        ) : null}

        {d.review_reason ? (
          <section>
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.reviewReason")}</h3>
            <p className="mt-1 text-sm">{d.review_reason}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {d.checker_name} · {f.dateTime(d.decided_at)}
            </p>
          </section>
        ) : null}

        <div data-tour="refusal">
          <BlockList blocks={serverBlocks.length ? serverBlocks : precheck} title={serverBlocks.length ? "block.title" : editable ? "block.titleWould" : "block.title"} />
        </div>

        {editable && (d.kind === "dispute_reply" ? can.disputes : can.propose) ? (
          <div className="flex flex-wrap gap-2 border-t pt-4" data-tour="submit">
            <Button type="button" className="tap" disabled={busy} onClick={() => run(() => act(() => submit({ data: { id: d.id } }), { success: t("decisions.submittedOk"), onBlocked: setServerBlocks }))}>
              {t("decisions.submit")}
            </Button>
            {fitsCalculator(d.proposal) ? (
              <Button asChild variant="outline" className="tap">
                <Link to="/propose" search={{ decision: d.id }}>
                  {t("decisions.refreshFigures")}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}

        {d.status === "Submitted" ? (
          can.review ? (
            <div className="space-y-3 border-t pt-4" data-tour="review">
              <div className="space-y-1.5">
                <Label htmlFor="review-reason">{t("decisions.reviewReason")}</Label>
                <Textarea id="review-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} placeholder={t("decisions.reviewReasonPlaceholder")} />
              </div>
              <div className="flex flex-wrap gap-2">
                {(["approve", "return", "reject"] as const).map((a) => (
                  <Button
                    key={a}
                    type="button"
                    variant={a === "approve" ? "default" : "outline"}
                    className="tap"
                    disabled={busy || reason.trim().length < 3}
                    onClick={() =>
                      run(async () => {
                        const done = await act(() => review({ data: { id: d.id, action: a, reason } }), { success: t(a === "approve" ? "decisions.approved" : a === "return" ? "decisions.returned" : "decisions.rejected"), onBlocked: setServerBlocks });
                        if (done) setReason("");
                      })
                    }
                  >
                    {t(`decisions.${a}`)}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <p className="border-t pt-4 text-sm text-muted-foreground">{t("decisions.cannotReview")}</p>
          )
        ) : null}

        {d.status === "Approved" && d.kind !== "dispute_reply" && d.kind !== "score_override" ? (
          <section className="space-y-3 border-t pt-4">
            {notice ? <DraftCard draft={notice} evidenceRefs={refs} proposal={d.proposal} compact /> : null}
            {can.draft ? (
              <Button
                type="button"
                variant="outline"
                className="tap"
                disabled={busy}
                onClick={() => run(() => act(() => makeDraft({ data: { kind: "merchant_notice", merchantId: d.merchant_id, proposal: d.proposal, locale } }), { success: (r) => t(draftNotice(r.source)) }))}
              >
                {busy ? t("ai.generating") : t("merchant.notice")}
              </Button>
            ) : null}
          </section>
        ) : null}

        {trail.length ? (
          <section className="border-t pt-4">
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("decisions.trail")}</h3>
            <div className="border">
              <AuditTimeline rows={trail} />
            </div>
          </section>
        ) : null}
      </div>
    </Panel>
  );
}
