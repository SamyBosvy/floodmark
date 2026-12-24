import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { BlockList, DraftCard } from "@/components/desk/parts";
import { useDesktop } from "@/hooks/use-desktop";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { addEvidenceFn, generateDraftFn, markDisputeSentFn, saveDecisionFn, submitDecisionFn } from "@/lib/desk/desk.functions";
import { decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { DisputeRow, EvidenceRow } from "@/lib/desk/types";
import { diffDays, todayUtc } from "@/lib/format";
import { EVIDENCE_CHECKLIST, checkEvidence, replyAdvice, winRateByReason, type Block, type DisputeReason } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/disputes")({
  validateSearch: z.object({ d: z.string().optional(), show: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.desk.title} · ${en.app.name}` }, { name: "description", content: en.desk.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, disputesQuery, evidenceQuery, draftsQuery, decisionsQuery]),
  component: DisputesPage,
});

const REASONS: DisputeReason[] = ["fraud", "not_received", "not_as_described", "cancelled_subscription", "duplicate"];
const LIMIT = 150;

function DisputesPage() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: disputes } = useSuspenseQuery(disputesQuery(desk.workspaceId));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(desk.workspaceId));
  const names = new Map(p.merchants.map((v) => [v.m.id, v.m.name]));
  const byDispute = new Map<string, EvidenceRow[]>();
  for (const e of evidence) {
    if (!e.dispute_id) continue;
    const list = byDispute.get(e.dispute_id) ?? [];
    list.push(e);
    byDispute.set(e.dispute_id, list);
  }
  const replies = disputes.filter((d) => d.type === "dispute");
  const showAll = search.show === "all";
  const toWork = replies.filter((d) => d.status === "open" || d.status === "ready_to_send");
  const rows = (showAll ? [...replies].sort((a, b) => b.reply_deadline.localeCompare(a.reply_deadline)) : toWork).slice(0, LIMIT);
  const total = showAll ? replies.length : toWork.length;
  // Side by side, the most urgent dispute is open from the start. On a narrow window the queue comes first.
  const desktop = useDesktop();
  const selected = search.d ? replies.find((d) => d.id === search.d) : desktop ? rows[0] : undefined;
  const detail = useRef<HTMLDivElement>(null);
  // A newly opened dispute is read from its top. On a phone it takes the queue's place, so the page goes back up too.
  useEffect(() => {
    if (!search.d) return;
    if (detail.current) detail.current.scrollTop = 0;
    if (!window.matchMedia("(min-width: 1024px)").matches) window.scrollTo(0, 0);
  }, [search.d]);
  const winRates = winRateByReason(replies);
  const check = (d: DisputeRow) => checkEvidence(d.reason, (byDispute.get(d.id) ?? []).map((e) => ({ type: e.type, date: e.dated_on })), d.payment_date);

  return (
    <>
      <PageHeader
        title={t("desk.title")}
        lead={`${t("desk.lead")} ${t("desk.queueCount", { n: toWork.length })}.`}
        actions={
          <div role="group" className="inline-flex border">
            {(["open", "all"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={showAll === (k === "all")}
                onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, show: k === "all" ? "all" : undefined }), replace: true })}
                className={cn("tap px-3 text-sm font-medium", showAll === (k === "all") ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
              >
                {t(k === "open" ? "desk.filterOpen" : "desk.filterAll")}
              </button>
            ))}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-[28rem_minmax(0,1fr)] 2xl:grid-cols-[32rem_minmax(0,1fr)]">
        <div className={cn("min-w-0 space-y-6", selected && "hidden lg:block")}>
          <Panel title={t("desk.queue")} {...(total > rows.length ? { hint: t("common.showing", { n: rows.length, total }) } : {})}>
            {rows.length === 0 ? (
              <Empty>{t("common.noRows")}</Empty>
            ) : (
              <ul className="divide-y">
                {rows.map((d) => {
                  const days = diffDays(d.reply_deadline, p.today);
                  const active = d.status === "open" || d.status === "ready_to_send";
                  const c = check(d);
                  const missing = c.missing.length + c.datedBeforePayment.length;
                  return (
                    <li key={d.id}>
                      <Link
                        to="/disputes"
                        search={(prev) => ({ ...prev, d: d.id })}
                        aria-current={selected?.id === d.id ? "true" : undefined}
                        resetScroll={false}
                        className={cn("block border-l-2 border-transparent px-4 py-2.5 hover:bg-accent", selected?.id === d.id && "border-primary bg-accent")}
                      >
                        <span className="flex items-baseline justify-between gap-3 text-sm font-medium">
                          <span className="min-w-0">{names.get(d.merchant_id)}</span>
                          <span className="num shrink-0">{f.eur(d.amount, 2)}</span>
                        </span>
                        <span className="mt-1 flex items-start justify-between gap-3">
                          <span className="min-w-0 text-xs text-muted-foreground">
                            <span className="num">{d.ref}</span> · {td(`disputeReason.${d.reason}`)}
                            {active ? (
                              <span className="block">{d.status === "ready_to_send" ? td("disputeStatus.ready_to_send") : `${t("desk.col.evidence")}: ${missing === 0 ? t("desk.evidenceReady") : t("desk.evidenceMissing", { n: missing })}`}</span>
                            ) : null}
                          </span>
                          {active ? (
                            <Tag level={days <= p.thresholds.disputeDueRedDays ? "act" : "neutral"}>{days < 0 ? t("desk.overdue") : days <= p.thresholds.disputeDueRedDays ? `${t("desk.dueSoon")}: ${f.rel(d.reply_deadline, p.today)}` : t("desk.due", { when: f.rel(d.reply_deadline, p.today) })}</Tag>
                          ) : (
                            <Tag level={d.outcome === "won" ? "safe" : d.outcome === "lost" ? "act" : "neutral"}>{d.outcome ? td(`outcome.${d.outcome}`) : td(`disputeStatus.${d.status}`)}</Tag>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
        {/* The opened dispute stays beside the queue while the queue scrolls, and scrolls by itself when it is taller than the window. */}
        <div ref={detail} className={cn("min-w-0 lg:sticky lg:self-start lg:overflow-y-auto", desk.mode === "demo" ? "lg:top-11 lg:max-h-[calc(100dvh-3.75rem)]" : "lg:top-4 lg:max-h-[calc(100dvh-2rem)]")}>
          {selected ? (
            <>
              <Link to="/disputes" search={(prev) => ({ ...prev, d: undefined })} className="mb-3 inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline lg:hidden">
                ← {t("desk.queue")}
              </Link>
              <div className="space-y-6">
              <DisputeDetail key={selected.id} d={selected} merchantName={names.get(selected.merchant_id) ?? ""} evidence={byDispute.get(selected.id) ?? []} winRate={winRates[selected.reason].rate} today={p.today} />
          <Panel title={t("desk.winRateTitle")} hint={t("desk.fraudReportNote")}>
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("desk.winRateCol.reason")}</th>
                  <th className="px-4 py-2 text-right font-medium">{t("desk.winRateCol.won")}</th>
                  <th className="px-4 py-2 text-right font-medium">{t("desk.winRateCol.lost")}</th>
                  <th className="px-4 py-2 text-right font-medium">{t("desk.winRateCol.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {REASONS.map((r) => (
                  <tr key={r}>
                    <td className="px-4 py-2">{t(`disputeReason.${r}`)}</td>
                    <td className="num px-4 py-2 text-right">{winRates[r].won}</td>
                    <td className="num px-4 py-2 text-right">{winRates[r].lost}</td>
                    <td className="num px-4 py-2 text-right font-medium">{winRates[r].rate === null ? "–" : f.pct(winRates[r].rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
              </div>
            </>
          ) : (
            <Panel className="hidden lg:block">
              <Empty>{t("desk.select")}</Empty>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

function DisputeDetail({ d, merchantName, evidence, winRate, today }: { d: DisputeRow; merchantName: string; evidence: EvidenceRow[]; winRate: number | null; today: string }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td, locale } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const addEvidence = useServerFn(addEvidenceFn);
  const makeDraft = useServerFn(generateDraftFn);
  const save = useServerFn(saveDecisionFn);
  const submit = useServerFn(submitDecisionFn);
  const markSent = useServerFn(markDisputeSentFn);
  const { data: drafts } = useSuspenseQuery(draftsQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const [busy, setBusy] = useState(false);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [reason, setReason] = useState("");
  const [evType, setEvType] = useState<string>(EVIDENCE_CHECKLIST[d.reason][0]?.type ?? "other");
  const [evDate, setEvDate] = useState(todayUtc());
  const [evText, setEvText] = useState("");

  const check = checkEvidence(d.reason, evidence.map((e) => ({ type: e.type, date: e.dated_on })), d.payment_date);
  const advice = replyAdvice(check, winRate);
  const draft = drafts.find((x) => x.dispute_id === d.id && x.kind === "dispute_reply" && x.status !== "rejected");
  const pending = decisions.find((x) => x.dispute_id === d.id && x.status === "Submitted");
  const refs = new Set(evidence.map((e) => e.ref));
  const open = d.status === "open";
  const typeName = (x: string) => td(`evidenceType.${x}`);

  const wrap = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setBlocks([]);
    await fn();
    setBusy(false);
  };
  const propose = (action: "reply" | "accept_loss") =>
    wrap(async () => {
      const saved = await act(() =>
        save({ data: { merchantId: d.merchant_id, kind: "dispute_reply", proposal: { action, disputeRef: d.ref }, evidenceIds: evidence.map((e) => e.ref), reason, disputeId: d.id, ...(action === "reply" && draft ? { aiDraftId: draft.id } : {}) } }),
      );
      if (!saved) return;
      const done = await act(() => submit({ data: { id: saved.id } }), { success: (r) => t("desk.submitted", { ref: r.ref }), onBlocked: setBlocks });
      if (done) setReason("");
    });

  return (
    <Panel title={t("desk.detailTitle", { ref: d.ref })} hint={`${merchantName} · ${td(`network.${d.network}`)} · ${td(`disputeReason.${d.reason}`)}`} actions={<Tag>{td(`disputeStatus.${d.status}`)}</Tag>}>
      <div className="space-y-5 px-4 py-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{t("common.amount")}</dt>
            <dd className="num font-medium">{f.eur(d.amount, 2)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("desk.col.deadline")}</dt>
            <dd className="num font-medium">
              {f.date(d.reply_deadline)} <span className="font-sans text-muted-foreground">({f.rel(d.reply_deadline, today)})</span>
            </dd>
          </div>
          <div className="num text-xs text-muted-foreground">{t("desk.paidOn", { date: f.date(d.payment_date) })}</div>
          <div className="num text-xs text-muted-foreground">{t("desk.openedOn", { date: f.date(d.opened_on) })}</div>
        </dl>

        <section>
          <h3 className="text-sm font-semibold">{t("desk.checklist")}</h3>
          <ul className="mt-2 divide-y border">
            {check.items.map((item) => (
              <li key={item.type} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-sm">
                {item.status === "attached" ? <Check className="size-4 text-safe" aria-hidden="true" /> : <X className={cn("size-4", item.required ? "text-act" : "text-muted-foreground")} aria-hidden="true" />}
                <span className="min-w-0">
                  {typeName(item.type)}
                  {item.afterPayment ? <span className="text-muted-foreground"> ({t("desk.afterPayment")})</span> : null}
                  <span className="ml-1 text-xs text-muted-foreground">· {t(item.required ? "common.required" : "common.optional")}</span>
                </span>
                <Tag level={item.status === "attached" ? "safe" : item.required ? "act" : "neutral"}>{t(item.status === "attached" ? "desk.attached" : item.status === "missing" ? "desk.missing" : "desk.misdated")}</Tag>
              </li>
            ))}
          </ul>
          <p className={cn("mt-2 text-sm", check.canReply ? "text-muted-foreground" : "font-medium")}>
            {check.canReply
              ? t("desk.allPresent")
              : [check.missing.length ? t("desk.missingList", { items: check.missing.map(typeName).join(", ") }) : "", check.datedBeforePayment.length ? t("desk.misdatedList", { items: check.datedBeforePayment.map(typeName).join(", ") }) : ""].filter(Boolean).join(" ")}
          </p>
        </section>

        <section>
          <h3 className="text-sm font-semibold">{t("desk.attachedEvidence")}</h3>
          {evidence.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">{t("desk.noEvidence")}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {evidence.map((e) => (
                <li key={e.id} className="border-l-2 border-border pl-3 text-sm">
                  <span className="num text-xs font-medium">{e.ref}</span> <span className="text-xs text-muted-foreground">· {typeName(e.type)} · {f.date(e.dated_on)}</span>
                  <span className="block">{e.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={cn("border-l-2 px-3 py-2 text-sm", advice.action === "reply" ? "border-safe bg-safe-soft" : "border-watch bg-watch-soft")}>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("desk.advice")}</p>
          <p className="mt-0.5 font-medium">{advice.action === "reply" ? t("desk.adviceReply") : td(`desk.adviceAccept_${advice.why}`, { rate: winRate === null ? "–" : f.pct(winRate) })}</p>
        </section>

        {draft ? <DraftCard draft={draft} evidenceRefs={refs} compact /> : null}
        <BlockList blocks={blocks} title="block.title" />
        {pending ? <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">{t("desk.waitingApproval", { ref: pending.ref })}</p> : null}

        {d.status === "ready_to_send" ? (
          <div className="space-y-2">
            <p className="text-sm">{t("desk.approvedReady")}</p>
            {can.disputes ? (
              <Button type="button" className="tap" disabled={busy} onClick={() => wrap(() => act(() => markSent({ data: { disputeId: d.id } }), { success: t("desk.markedSent") }))}>
                {t("desk.markSent")}
              </Button>
            ) : null}
            <p className="text-xs text-muted-foreground">{t("desk.markSentHint")}</p>
          </div>
        ) : null}

        {open && can.disputes && !pending ? (
          <>
            <section className="space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{t("desk.addEvidence")}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ev-type">{t("desk.evidenceTypeLabel")}</Label>
                  <Select value={evType} onValueChange={setEvType}>
                    <SelectTrigger id="ev-type" className="tap">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[...EVIDENCE_CHECKLIST[d.reason].map((i) => i.type), "other"].map((x) => (
                        <SelectItem key={x} value={x}>
                          {typeName(x)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ev-date">{t("desk.evidenceDate")}</Label>
                  <Input id="ev-date" type="date" value={evDate} max={todayUtc()} onChange={(e) => setEvDate(e.target.value)} className="tap" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ev-text">{t("desk.evidenceText")}</Label>
                <Input id="ev-text" value={evText} onChange={(e) => setEvText(e.target.value)} maxLength={400} className="tap" />
              </div>
              <Button
                type="button"
                variant="outline"
                className="tap"
                disabled={busy || evText.trim().length < 3 || !evDate}
                onClick={() =>
                  wrap(async () => {
                    const done = await act(() => addEvidence({ data: { disputeId: d.id, type: evType, datedOn: evDate, text: evText } }), { success: (r) => t("desk.evidenceAdded", { ref: r.ref }) });
                    if (done) setEvText("");
                  })
                }
              >
                {t("desk.addEvidence")}
              </Button>
            </section>

            <section className="space-y-3 border-t pt-4">
              <div className="space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  className="tap"
                  disabled={busy || !check.canReply}
                  onClick={() => wrap(() => act(() => makeDraft({ data: { kind: "dispute_reply", merchantId: d.merchant_id, disputeId: d.id, locale } }), { success: (r) => t(r.source === "template" ? "ai.unavailable" : "ai.created") }))}
                >
                  {busy ? t("ai.generating") : t("desk.draftReply")}
                </Button>
                <p className="text-xs text-muted-foreground">{check.canReply ? t("desk.draftReplyHint") : t("desk.replyDisabled")}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reply-reason">{t(advice.action === "reply" ? "desk.replyReason" : "desk.acceptReason")}</Label>
                <Textarea id="reply-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="tap" disabled={busy || !check.canReply || reason.trim().length < 10} onClick={() => propose("reply")}>
                  {t("desk.submitReply")}
                </Button>
                <Button type="button" variant="outline" className="tap" disabled={busy || reason.trim().length < 10} onClick={() => propose("accept_loss")}>
                  {t("desk.submitAccept")}
                </Button>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
