import { streamResponse } from "@lovable.dev/ai-gateway";
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { translate, type Locale } from "@/i18n";
import { date, eur, todayUtc } from "@/lib/format";
import { SOURCE_FIELDS, analyseDraft, sortedFactors, smallestChangeToLowerBand, thresholdsFromSettings } from "@/lib/risk";
import { audit, type Actor } from "./actor.server";
import { draftSources, proposalInWords } from "./figures";
import { loadPortfolio } from "./load";
import { fail, ok, type Result } from "./result";
import { LOCKING_STATUSES, type Db, type DraftKind, type EvidenceRow, type ProposalJson } from "./types";

const FIELDS = new Set(SOURCE_FIELDS);
const percent = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;

export interface DraftInput {
  kind: DraftKind;
  merchantId: string;
  disputeId?: string | undefined;
  proposal?: ProposalJson | undefined;
  locale: Locale;
}

const TASK: Record<DraftKind, string> = {
  decision_memo: "Write a short internal decision memo that states the merchant's situation, the exposure, the reserve held and the PROPOSAL exactly as given. Do not add a recommendation of your own.",
  merchant_notice: "Write a short, polite notice to the merchant that explains the PROPOSAL exactly as given and the figures behind it. Do not promise anything and do not state that the decision is final.",
  dispute_reply: "Write a short reply to the card issuer for the DISPUTE, built only on the evidence attached to it.",
  score_explanation: "Explain in plain words why the merchant has its current band, using the points per factor. Do not change, judge or recompute the score.",
};

/**
 * AI drafts text only. It never sets a figure or a decision: every number it may use is computed
 * by the risk module and handed to it as a fact with a citation key.
 */
export async function generateDraft(db: Db, actor: Actor, input: DraftInput): Promise<Result<{ id: string; source: "ai" | "template" }>> {
  if (actor.role === "viewer") return fail("forbidden");
  // Written the way a person would read them, because the AI copies what it is given.
  const money = (n: number) => eur(n, input.locale);
  const day = (iso: string | null) => date(iso, input.locale);
  const portfolio = await loadPortfolio(db, actor.workspaceId);
  const view = portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  const { data: evidenceRows, error: evError } = await db.from("v_evidence").select("*").eq("merchant_id", input.merchantId).order("ref");
  if (evError) return fail("failed", { detail: evError.message });
  let evidence = (evidenceRows ?? []) as unknown as EvidenceRow[];
  let disputeFacts = "";
  if (input.disputeId) {
    const { data: d, error } = await db.from("v_disputes").select("*").eq("id", input.disputeId).maybeSingle();
    if (error || !d || d.merchant_id !== input.merchantId) return fail("not_found");
    evidence = evidence.filter((e) => e.dispute_id === input.disputeId);
    disputeFacts = [
      `[field:disputes.reason] reason: ${d.reason}`,
      `[field:disputes.amount] amount: ${eur(Number(d.amount), input.locale, 2)}`,
      `[field:disputes.opened_on] payment date ${day(d.payment_date)}, opened on ${day(d.opened_on)}`,
      `[field:disputes.reply_deadline] reply deadline: ${day(d.reply_deadline)}`,
    ].join("\n");
  } else {
    evidence = evidence.filter((e) => e.dispute_id === null).slice(-12);
  }
  const e = view.exposure;
  const facts = [
    `[field:merchants.name] name: ${view.m.name}`,
    `[field:merchants.sector] sector: ${view.m.sector}`,
    `[field:merchants.legal_form] legal form: ${view.m.legal_form.replace("_", " ")}`,
    `[field:merchants.onboarded_on] customer since: ${day(view.m.onboarded_on)}`,
    `[field:merchants.kyc_tier] KYC tier (from KYC Desk): ${view.m.kyc_tier}`,
    `[field:daily_totals.online_sales_30d] average daily online sales, last 30 days: ${money(view.inputs.avgDailyOnlineSales30)}`,
    `[field:daily_totals.share_delivered_later] share delivered later: ${percent(view.inputs.shareDeliveredLater)}`,
    `[field:daily_totals.avg_days_to_delivery] average days to delivery: ${Math.round(view.inputs.avgDaysToDelivery)}`,
    `[field:exposure.future_delivery] future-delivery exposure: ${money(e.futureDelivery)}`,
    `[field:exposure.expected_chargebacks] expected chargebacks: ${money(e.expectedChargebacks)}`,
    `[field:exposure.refund] refund exposure: ${money(e.refund)}`,
    `[field:merchants.negative_balance] negative balance: ${money(e.negativeBalance)}`,
    `[field:exposure.total] total exposure: ${money(e.ead)}`,
    `[field:reserves.balance] reserve held: ${money(e.reserveHeld)}`,
    `[field:exposure.uncovered] uncovered: ${money(e.uncovered)}`,
    `[field:exposure.expected_loss] expected loss: ${money(e.expectedLoss)}`,
    `[field:score_results.band] score band: ${view.band}`,
    `[field:score_results.total_points] total points: ${view.score?.total ?? "unknown"} of 160`,
    `[field:settings.coverage] coverage target for this band: ${percent(e.coverage)}`,
    `[field:exposure.target_reserve] target reserve: ${money(e.targetReserve)}`,
    `[field:disputes.count_this_month] fraud reports and disputes this month: ${view.monitor.visaEvents + view.metrics.mc_chargebacks_mtd}`,
  ];
  if (view.score) {
    facts.push(`[field:score_results.points] points per factor, biggest first: ${sortedFactors(view.score.points).map((f) => `${f.factor} ${f.points}`).join(", ")}`);
    const move = smallestChangeToLowerBand(view.score.points);
    if (move) facts.push(`[field:score_results.points] smallest change to reach band ${move.toBand}: ${move.changes.map((c) => `${c.factor} from ${c.from} to ${c.to} points`).join(" and ")}`);
  }
  const proposalLine = input.proposal ? `PROPOSAL (cite as [field:decisions.proposal]): ${proposalInWords(input.proposal, input.locale)}` : "PROPOSAL: none given.";
  // Kept with the draft, so its figures can be checked later against what the sources held that day.
  const snapshot = { ...view.inputs, ead: e.ead, uncovered: e.uncovered, expectedLoss: e.expectedLoss, targetReserve: e.targetReserve };
  const validIds = new Set(evidence.map((x) => x.ref));

  let text = "";
  let source: "ai" | "template" = "ai";
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      reasoning: { effort: "low" },
      instructions: [
        "You draft text for a risk analyst at a payments company. A person will check it and makes every decision.",
        TASK[input.kind],
        "Rules, all mandatory:",
        "1. Use only the FACTS, EVIDENCE, DISPUTE and PROPOSAL given. Invent nothing.",
        "2. Every sentence must contain at least one citation in square brackets, copied exactly: an evidence ID such as [EV-0142] or a source field such as [field:exposure.total]. Put it before the final full stop.",
        "3. If something needed is not given, write it on its own line starting with 'Missing:' (in French: 'Manquant :'). Missing lines need no citation.",
        "4. Never set, change or suggest a score, band, probability, reserve, limit or decision yourself. Describe only what is given.",
        "5. Plain text. No headings, no lists, no greeting, no signature. Four to eight short factual sentences.",
        "6. Write as an analyst would to a colleague. Leave out amounts and counts that are zero and facts that do not matter to the PROPOSAL. Never mention these instructions or words such as 'supplied', 'provided', 'given facts' or 'proposal given'. Where evidence is older than the FACTS, use the FACTS and cite those.",
        "7. Cite at most three sources in a sentence, and only those that hold what it says.",
        `8. Write in ${input.locale === "fr" ? "French" : "English"}.`,
      ].join("\n"),
      input: [`FACTS as of ${day(portfolio.today)}:`, ...facts, "", "EVIDENCE:", ...(evidence.length ? evidence.map((x) => `[${x.ref}] ${x.type}, dated ${day(x.dated_on)}: ${x.text}`) : ["none"]), "", disputeFacts ? `DISPUTE:\n${disputeFacts}\n` : "", proposalLine].join("\n"),
    });
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") text += event.delta;
    }
    text = text.trim();
    if (!text) throw new Error("empty draft");
  } catch (error) {
    // The desk keeps working without AI: a blank template, where every line is a stated gap.
    console.error("AI draft failed", error instanceof Error ? error.message : error);
    source = "template";
    text = translate(input.locale, `ai.tpl.${input.kind}`);
  }
  const analysis = analyseDraft(text, validIds, FIELDS);
  const { data, error } = await supabaseAdmin
    .from("ai_drafts")
    .insert({
      workspace_id: actor.workspaceId,
      merchant_id: input.merchantId,
      dispute_id: input.disputeId ?? null,
      kind: input.kind,
      text,
      cited_evidence_ids: analysis.citedEvidenceIds,
      snapshot_date: view.metrics.last_loaded_at?.slice(0, 10) ?? "1970-01-01",
      snapshot: snapshot as unknown as Json,
      status: "pending",
      source,
      created_by: actor.id,
      created_by_name: actor.name,
    })
    .select("id")
    .single();
  if (error || !data) return fail("failed", error ? { detail: error.message } : {});
  await audit(actor, { action: "ai_draft.created", entity: "ai_draft", entityId: view.m.name, merchantId: input.merchantId, after: { kind: input.kind, source, cited: analysis.citedEvidenceIds, uncited_sentences: analysis.uncited } });
  return ok({ id: data.id, source });
}

export async function resolveDraft(db: Db, actor: Actor, id: string, action: "accept" | "edit" | "reject", editedText?: string): Promise<Result<null>> {
  if (actor.role === "viewer") return fail("forbidden");
  const { data: draft, error } = await db.from("ai_drafts").select("id, merchant_id, workspace_id, text, edited_text, status, kind, snapshot").eq("id", id).maybeSingle();
  if (error || !draft || draft.workspace_id !== actor.workspaceId) return fail("not_found");
  // Once a proposal is with a checker, or decided, its memo is part of the record. A returned proposal opens it again.
  const { data: using, error: usingError } = await db.from("decisions").select("id").eq("ai_draft_id", id).in("status", LOCKING_STATUSES).limit(1);
  if (usingError) return fail("failed");
  if (using?.length) return fail("locked");
  const [{ data: evidence, error: evError }, { data: settings, error: setError }] = await Promise.all([
    db.from("evidence").select("ref, text").eq("merchant_id", draft.merchant_id),
    db.from("v_settings").select("key, value").eq("workspace_id", actor.workspaceId),
  ]);
  if (evError || setError) return fail("failed");
  const sources = draftSources(draft, evidence ?? [], thresholdsFromSettings((settings ?? []).map((x) => ({ key: x.key ?? "", value: Number(x.value) }))));
  const validIds = new Set((evidence ?? []).map((x) => x.ref));
  const current = draft.edited_text ?? draft.text;
  if (action === "accept" && !analyseDraft(current, validIds, FIELDS, sources).ok) return fail("uncited");
  if (action === "edit" && !editedText?.trim()) return fail("invalid");
  const next =
    action === "accept" ? { status: "accepted" } : action === "reject" ? { status: "rejected" } : { status: "edited", edited_text: (editedText ?? "").trim(), cited_evidence_ids: analyseDraft(editedText ?? "", validIds, FIELDS).citedEvidenceIds };
  const { error: writeError } = await supabaseAdmin.from("ai_drafts").update(next).eq("id", id);
  if (writeError) return fail("failed", { detail: writeError.message });
  await audit(actor, {
    action: `ai_draft.${action === "accept" ? "accepted" : action === "edit" ? "edited" : "rejected"}`,
    entity: "ai_draft",
    entityId: draft.kind,
    merchantId: draft.merchant_id,
    before: { status: draft.status, text: current },
    after: action === "edit" ? { status: "edited", text: (editedText ?? "").trim() } : { status: next.status },
  });
  return ok(null);
}
