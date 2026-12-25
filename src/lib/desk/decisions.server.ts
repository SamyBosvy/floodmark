import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { addDays, diffDays, todayUtc } from "@/lib/format";
import { MAX_BULK_LOSSES, SOURCE_FIELDS, ce3Text, checkCe3, checkDecision, type Block, type Ce3Input, type StepEvent } from "@/lib/risk";
import { audit, canPropose, canReview, canWorkDisputes, type Actor } from "./actor.server";
import { approvedReserve, figuresOf, reviewEntry } from "./effects";
import { endsWith, stateOf, stepEntry, stepsByDispute } from "./dispute-steps";
import { draftSources } from "./figures";
import { loadAudit, loadDecisions, loadPortfolio, loadPortfolioTrend } from "./load";
import { toProposal } from "./memo";
import { fail, ok, type Result } from "./result";
import { planFor } from "./review-plan";
import { raiseReason, raisesOf } from "./raises";
import type { Locale } from "@/i18n";
import type { Db, DecisionKind, DecisionRow, DisputeRow, ProposalJson } from "./types";

const FIELDS = new Set(SOURCE_FIELDS);

export interface SaveDecisionInput {
  id?: string | undefined;
  merchantId: string;
  kind: DecisionKind;
  proposal: ProposalJson;
  evidenceIds: string[];
  reason: string;
  disputeId?: string | undefined;
  aiDraftId?: string | undefined;
}

function mayPropose(actor: Actor, kind: DecisionKind): boolean {
  if (kind === "dispute_reply") return canWorkDisputes(actor);
  return canPropose(actor);
}

async function readDecision(db: Db, id: string, ws: string): Promise<DecisionRow | null> {
  const { data, error } = await db.from("v_decisions").select("*").eq("id", id).eq("workspace_id", ws).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as DecisionRow | null) ?? null;
}

/** The figures a proposal rests on, taken from today's data by the server, never from the browser. */
async function snapshotFor(db: Db, actor: Actor, merchantId: string) {
  const portfolio = await loadPortfolio(db, actor.workspaceId);
  const view = portfolio.merchants.find((v) => v.m.id === merchantId);
  if (!view) return null;
  return { portfolio, view, snapshot: figuresOf(view) };
}

/** Creates a draft, or updates a draft or returned proposal. The snapshot is refreshed to today's data. */
export async function saveDecision(db: Db, actor: Actor, input: SaveDecisionInput): Promise<Result<{ id: string; ref: string }>> {
  if (!mayPropose(actor, input.kind)) return fail("forbidden");
  const snap = await snapshotFor(db, actor, input.merchantId);
  if (!snap) return fail("not_found");
  if (input.disputeId) {
    const { data: dispute, error } = await db.from("disputes").select("merchant_id,workspace_id,type").eq("id", input.disputeId).maybeSingle();
    if (error || !dispute || dispute.merchant_id !== input.merchantId || dispute.workspace_id !== actor.workspaceId || dispute.type !== "dispute") return fail("invalid");
  }
  if (input.aiDraftId) {
    const { data: draft, error } = await db.from("ai_drafts").select("merchant_id,workspace_id").eq("id", input.aiDraftId).maybeSingle();
    if (error || !draft || draft.merchant_id !== input.merchantId || draft.workspace_id !== actor.workspaceId) return fail("invalid");
  }
  const today = snap.view.metrics.last_loaded_at?.slice(0, 10) ?? "1970-01-01";
  const values = {
    kind: input.kind,
    proposal: input.proposal as unknown as NonNullable<Json>,
    evidence_ids: input.evidenceIds,
    merchant_id: input.merchantId,
    reason: input.reason.trim() || null,
    snapshot_date: today,
    snapshot: snap.snapshot as unknown as Json,
    dispute_id: input.disputeId ?? null,
    ai_draft_id: input.aiDraftId ?? null,
  };
  if (input.id) {
    const existing = await readDecision(db, input.id, actor.workspaceId);
    if (!existing || existing.merchant_id !== input.merchantId) return fail("not_found");
    if (existing.maker_id !== actor.id && !existing.rel) return fail("forbidden");
    if (existing.status !== "Draft" && existing.status !== "Returned") return fail("invalid");
    // The view has already moved a seed row's dates to today; the database stores them as they are shown.
    const { error } = await supabaseAdmin.rpc("commit_decision", {
      p_actor: actor.id, p_workspace: actor.workspaceId, p_id: input.id,
      p_values: { ...values, created_at: existing.created_at, previous_snapshot_date: existing.snapshot_date },
    });
    if (error) return fail("failed", { detail: error.message });
    return ok({ id: input.id, ref: existing.ref });
  }
  const { data, error } = await supabaseAdmin.rpc("commit_decision", { p_actor: actor.id, p_workspace: actor.workspaceId, p_id: null as unknown as string, p_values: values });
  if (error || !data) return fail("failed", error ? { detail: error.message } : {});
  return ok(data as { id: string; ref: string });
}

async function blocksFor(db: Db, actor: Actor, d: DecisionRow, phase: "submit" | "approve", reviewReason?: string): Promise<Block[] | null> {
  const [merchant, evidence, draft, settings] = await Promise.all([
    db.from("merchants").select("legal_form").eq("id", d.merchant_id).maybeSingle(),
    db.from("evidence").select("ref, text").eq("merchant_id", d.merchant_id),
    d.ai_draft_id ? db.from("v_ai_drafts").select("text, edited_text, status, snapshot_date, snapshot, merchant_id").eq("id", d.ai_draft_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    db.from("v_settings").select("key, value").eq("workspace_id", actor.workspaceId),
  ]);
  if (merchant.error || evidence.error || draft.error || settings.error || !merchant.data) return null;
  const { thresholdsFromSettings } = await import("@/lib/risk");
  const t = thresholdsFromSettings((settings.data ?? []).map((s) => ({ key: s.key ?? "", value: Number(s.value) })));
  if (draft.data && draft.data.merchant_id !== d.merchant_id) return [{ code: "unknown_evidence", detail: { ids: "AI draft belongs to another merchant" } }];
  const draftText = draft.data && draft.data.status !== "rejected" ? (draft.data.edited_text ?? draft.data.text) : null;
  const blocks = checkDecision(
    {
      phase,
      snapshotDate: d.snapshot_date,
      today: todayUtc(),
      makerId: phase === "submit" ? actor.id : d.maker_id,
      checkerId: phase === "approve" ? actor.id : null,
      isSoleTrader: merchant.data.legal_form === "sole_trader",
      humanReason: d.reason,
      reviewReason: reviewReason ?? null,
      draftText,
      draftSnapshotDate: draft.data?.snapshot_date ?? null,
      draftFigures: draft.data ? draftSources(draft.data, evidence.data ?? [], t, d.proposal) : undefined,
      validEvidenceIds: new Set((evidence.data ?? []).map((e) => e.ref)),
      validFields: FIELDS,
      citedEvidenceIds: d.evidence_ids,
    },
    t,
  );
  if (d.kind === "dispute_reply" && "action" in d.proposal && d.proposal.action === "reply") {
    const { checkEvidence } = await import("@/lib/risk");
    const { data: dispute } = await db.from("v_disputes").select("reason,payment_date,merchant_id,type").eq("id", d.dispute_id ?? "").maybeSingle();
    const { data: ev } = await db.from("v_evidence").select("type,dated_on").eq("dispute_id", d.dispute_id ?? "");
    if (!dispute || dispute.merchant_id !== d.merchant_id || dispute.type !== "dispute" ||
        !checkEvidence(dispute.reason as import("@/lib/risk").DisputeReason, (ev ?? []).map(e => ({type:e.type ?? "",date:e.dated_on ?? ""})), dispute.payment_date ?? "").canReply) {
      blocks.push({ code: "unknown_evidence", detail: { ids: "Required dispute evidence is missing or dated before the payment" } });
    }
  }
  return blocks;
}

async function logBlocked(actor: Actor, d: DecisionRow, phase: string, blocks: Block[]) {
  await audit(actor, {
    action: "decision.blocked",
    entity: "decision",
    entityId: d.ref,
    merchantId: d.merchant_id,
    before: { status: d.status },
    after: { attempted: phase, blocks: blocks.map((b) => b.code), detail: blocks.map((b) => b.detail) },
    reason: blocks.map((b) => b.code).join(", "),
  });
}

/** Submits a draft for review. Refused, with the reasons, when a rule is broken; every refusal is logged. */
export async function submitDecision(db: Db, actor: Actor, id: string): Promise<Result<{ ref: string }>> {
  const d = await readDecision(db, id, actor.workspaceId);
  if (!d) return fail("not_found");
  if (!mayPropose(actor, d.kind)) return fail("forbidden");
  if (d.maker_id !== actor.id && !d.rel) return fail("forbidden");
  if (d.status !== "Draft" && d.status !== "Returned") return fail("invalid");
  const blocks = await blocksFor(db, actor, d, "submit");
  if (!blocks) return fail("failed");
  if (blocks.length > 0) {
    await logBlocked(actor, d, "submit", blocks);
    return fail("blocked", { blocks });
  }
  const { error } = await supabaseAdmin.rpc("commit_submit", { p_actor: actor.id, p_workspace: actor.workspaceId, p_decision: id, p_snapshot_date: d.snapshot_date, p_created_at: d.created_at });
  if (error) return fail("failed", { detail: error.message });
  return ok({ ref: d.ref });
}

/** Computes reserve effects without writing; the database commits effects and audit together. */
async function reserveEffect(db: Db, actor: Actor, d: DecisionRow): Promise<Json | null> {
  if (!toProposal(d.proposal)) return null;
  const snap = await snapshotFor(db, actor, d.merchant_id);
  if (!snap) throw new Error("merchant not found");
  return approvedReserve(snap.view, d.proposal, snap.portfolio.thresholds, todayUtc()) as unknown as Json;
}

export async function reviewDecision(db: Db, actor: Actor, id: string, action: "approve" | "return" | "reject", reason: string): Promise<Result<{ ref: string }>> {
  const d = await readDecision(db, id, actor.workspaceId);
  if (!d) return fail("not_found");
  if (!canReview(actor)) return fail("forbidden");
  if (d.status !== "Submitted") return fail("invalid");
  let blocks = await blocksFor(db, actor, d, "approve", reason);
  if (!blocks) return fail("failed");
  // Returning or rejecting only needs a second person and a reason; the other rules guard approval.
  if (action !== "approve") blocks = blocks.filter((b) => b.code === "same_person" || b.code === "review_reason_missing");
  if (blocks.length > 0) {
    await logBlocked(actor, d, action, blocks);
    return fail("blocked", { blocks });
  }
  const status = action === "approve" ? "Approved" : action === "return" ? "Returned" : "Rejected";
  const reserve = action === "approve" ? await reserveEffect(db, actor, d) : null;
  const { error } = await supabaseAdmin.rpc("commit_review", {
    p_actor: actor.id, p_workspace: actor.workspaceId, p_decision: id,
    p_status: status, p_reason: reason.trim(), ...(reserve ? { p_reserve: reserve } : {}),
  });
  if (error) return fail("failed", { detail: error.message });
  return ok({ ref: d.ref });
}

/** Records that a person looked at a merchant. It lives in the append-only log, so it can be neither edited nor removed. */
export async function recordReview(db: Db, actor: Actor, input: { merchantId: string; note: string; nextOn: string }): Promise<Result<{ next: string }>> {
  if (!canPropose(actor)) return fail("forbidden");
  const [portfolio, decisions, log, trends] = await Promise.all([loadPortfolio(db, actor.workspaceId), loadDecisions(db, actor.workspaceId), loadAudit(db, actor.workspaceId), loadPortfolioTrend(db, actor.workspaceId)]);
  const view = portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  const today = todayUtc();
  const plan = planFor(view, today, decisions, log, trends?.find((x) => x.merchant_id === view.m.id));
  const entry = reviewEntry(view, input.nextOn, today, plan.triggers);
  if (!entry) return fail("invalid");
  await audit(actor, { ...entry, reason: input.note.trim() });
  return ok({ next: input.nextOn });
}

export interface GroupResult {
  /** References of the decisions that went through. */
  done: string[];
  failed: number;
}

/**
 * Proposes accepting several small losses. Each dispute gets its own decision, its own checks and its own log entries,
 * exactly as if they had been proposed one by one; only the reason is shared.
 */
export async function acceptLosses(db: Db, actor: Actor, disputeIds: string[], reason: string): Promise<Result<GroupResult>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const ids = [...new Set(disputeIds)].slice(0, MAX_BULK_LOSSES);
  const { data, error } = await db.from("v_disputes").select("id, ref, merchant_id, status, type").eq("workspace_id", actor.workspaceId).in("id", ids);
  if (error) return fail("failed", { detail: error.message });
  const { data: waiting, error: waitingError } = await db.from("decisions").select("dispute_id").eq("workspace_id", actor.workspaceId).eq("status", "Submitted").in("dispute_id", ids);
  if (waitingError) return fail("failed", { detail: waitingError.message });
  const taken = new Set((waiting ?? []).map((d) => d.dispute_id));
  const out: GroupResult = { done: [], failed: 0 };
  for (const id of ids) {
    const d = (data ?? []).find((x) => x.id === id);
    if (!d?.ref || !d.merchant_id || d.type !== "dispute" || d.status !== "open" || taken.has(id)) {
      out.failed += 1;
      continue;
    }
    const saved = await saveDecision(db, actor, { merchantId: d.merchant_id, kind: "dispute_reply", proposal: { action: "accept_loss", disputeRef: d.ref }, evidenceIds: [], reason, disputeId: id });
    const sent = saved.ok ? await submitDecision(db, actor, saved.data.id) : saved;
    if (sent.ok) out.done.push(sent.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}

/**
 * Sends the raises the delivery triggers call for. Which merchants, how much and why is worked out here again; the
 * caller only says which of them to leave out. Sole traders are refused: their reason has to be written by a person.
 */
export async function sendRaises(db: Db, actor: Actor, merchantIds: string[], locale: Locale): Promise<Result<GroupResult>> {
  if (!canPropose(actor)) return fail("forbidden");
  const [p, trends, decisions] = await Promise.all([loadPortfolio(db, actor.workspaceId), loadPortfolioTrend(db, actor.workspaceId), loadDecisions(db, actor.workspaceId)]);
  const ready = new Map(raisesOf(p, trends ?? [], decisions).filter((x) => !x.byHand).map((x) => [x.v.m.id, x]));
  const out: GroupResult = { done: [], failed: 0 };
  for (const id of [...new Set(merchantIds)].slice(0, MAX_BULK_LOSSES)) {
    const x = ready.get(id);
    const saved = x ? await saveDecision(db, actor, { merchantId: id, kind: "reserve", proposal: x.proposal, evidenceIds: [], reason: raiseReason(x, locale) }) : null;
    const sent = saved?.ok ? await submitDecision(db, actor, saved.data.id) : null;
    if (sent?.ok) out.done.push(sent.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}

/** Approves several accepted losses with one reason. Anything else has to be reviewed on its own. */
export async function approveLosses(db: Db, actor: Actor, decisionIds: string[], reason: string): Promise<Result<GroupResult>> {
  if (!canReview(actor)) return fail("forbidden");
  const out: GroupResult = { done: [], failed: 0 };
  for (const id of [...new Set(decisionIds)].slice(0, MAX_BULK_LOSSES)) {
    const d = await readDecision(db, id, actor.workspaceId);
    const isLoss = d?.kind === "dispute_reply" && "action" in d.proposal && d.proposal.action === "accept_loss";
    const res = isLoss ? await reviewDecision(db, actor, id, "approve", reason) : null;
    if (res?.ok) out.done.push(res.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}

/** Evidence of any kind but one: a purchase history goes through its own check. */
export async function addEvidence(db: Db, actor: Actor, input: { disputeId: string; type: string; datedOn: string; text: string }): Promise<Result<{ ref: string }>> {
  return input.type === "purchase_history" ? fail("invalid") : fileEvidence(db, actor, input);
}

/** Files a purchase history as evidence, only when it meets Visa's Compelling Evidence 3.0. */
export async function addPurchaseHistory(db: Db, actor: Actor, input: { disputeId: string } & Ce3Input): Promise<Result<{ ref: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const { data, error } = await db.from("v_disputes").select("network, reason, opened_on, status").eq("id", input.disputeId).eq("workspace_id", actor.workspaceId).maybeSingle();
  if (error || !data) return fail("not_found");
  const d = data as unknown as Pick<DisputeRow, "network" | "reason" | "opened_on" | "status">;
  if (d.status !== "open" || checkCe3(d, input).length > 0) return fail("invalid");
  return fileEvidence(db, actor, { disputeId: input.disputeId, type: "purchase_history", datedOn: todayUtc(), text: ce3Text(input) });
}

async function fileEvidence(db: Db, actor: Actor, input: { disputeId: string; type: string; datedOn: string; text: string }): Promise<Result<{ ref: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const { data: dispute, error: readError } = await db.from("disputes").select("id, merchant_id, ref, workspace_id, rel").eq("id", input.disputeId).maybeSingle();
  if (readError || !dispute || dispute.workspace_id !== actor.workspaceId) return fail("not_found");
  // Evidence on a seed dispute moves with that dispute's clock, so "dated after the payment" stays true tomorrow.
  let storedDate = input.datedOn;
  if (dispute.rel) {
    const { data: ws, error: wsError } = await db.from("workspaces").select("anchor_date").eq("id", actor.workspaceId).maybeSingle();
    if (wsError || !ws) return fail("failed");
    storedDate = addDays(input.datedOn, -diffDays(todayUtc(), ws.anchor_date));
  }
  if (input.datedOn > addDays(todayUtc(), 1)) return fail("invalid");
  const { data: ref, error } = await supabaseAdmin.rpc("commit_evidence", {
    p_actor: actor.id, p_workspace: actor.workspaceId, p_dispute: dispute.id, p_type: input.type, p_stored_date: storedDate, p_shown_date: input.datedOn, p_text: input.text.trim(),
  });
  if (error || !ref) return fail("failed", error ? { detail: error.message } : {});
  return ok({ ref });
}

export async function markDisputeSent(db: Db, actor: Actor, disputeId: string): Promise<Result<{ ref: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const { data: dispute, error: readError } = await db.from("disputes").select("id, merchant_id, ref, status, workspace_id").eq("id", disputeId).maybeSingle();
  if (readError || !dispute || dispute.workspace_id !== actor.workspaceId) return fail("not_found");
  if (dispute.status !== "ready_to_send") return fail("invalid");
  const { error } = await supabaseAdmin.rpc("commit_dispute_sent", { p_actor: actor.id, p_workspace: actor.workspaceId, p_dispute: disputeId });
  if (error) return fail("failed", { detail: error.message });
  return ok({ ref: dispute.ref });
}

/**
 * Records what happened after the reply was sent. The log is written first, because the state of the case is read from
 * it; the row then takes the result. If only the second part fails, recording the same end again completes it.
 */
export async function recordStep(db: Db, actor: Actor, input: { disputeId: string; step: StepEvent; note: string }): Promise<Result<{ ref: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const [found, log] = await Promise.all([db.from("v_disputes").select("*").eq("id", input.disputeId).eq("workspace_id", actor.workspaceId).maybeSingle(), loadAudit(db, actor.workspaceId)]);
  if (found.error || !found.data) return fail("not_found");
  const d = found.data as unknown as DisputeRow;
  const state = stateOf(d, stepsByDispute(log));
  const end = endsWith(input.step);
  const unfinished = d.status === "sent" && state.turn === null && end !== null && end === state.outcome;
  if (!unfinished) {
    const entry = stepEntry(d, state, input.step, canReview(actor));
    if ("refused" in entry) return fail(entry.refused);
    await audit(actor, { ...entry, reason: input.note.trim() });
  }
  if (end) {
    const { error } = await supabaseAdmin.from("disputes").update({ status: "closed", outcome: end }).eq("id", d.id).eq("workspace_id", actor.workspaceId).eq("status", "sent");
    if (error) return fail("failed", { detail: error.message });
  }
  return ok({ ref: d.ref });
}

/** Thresholds follow the same four-eyes rule as decisions: this only proposes the change. */
export async function proposeSetting(actor: Actor, key: string, value: number, reason: string): Promise<Result<null>> {
  if (!canReview(actor)) return fail("forbidden");
  const { error } = await supabaseAdmin.rpc("propose_setting", { p_actor: actor.id, p_workspace: actor.workspaceId, p_key: key, p_value: value, p_reason: reason.trim() });
  if (error) return fail(error.code === "23505" ? "pending" : error.message.includes("unchanged") ? "invalid" : "failed", { detail: error.message });
  return ok(null);
}

export async function reviewSetting(actor: Actor, id: string, approve: boolean, reason: string): Promise<Result<null>> {
  if (!canReview(actor)) return fail("forbidden");
  const { error } = await supabaseAdmin.rpc("review_setting", { p_actor: actor.id, p_workspace: actor.workspaceId, p_change: id, p_approve: approve, p_reason: reason.trim() });
  if (error?.message.includes("same_person")) return fail("blocked", { blocks: [{ code: "same_person", detail: {} }] });
  if (error) return fail(error.message.includes("changed_since") ? "invalid" : "failed", { detail: error.message });
  return ok(null);
}
