import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { addDays, diffDays, todayUtc } from "@/lib/format";
import { SOURCE_FIELDS, checkDecision, proposalEffect, type Band, type Block, type Proposal } from "@/lib/risk";
import { audit, canPropose, canReview, canWorkDisputes, type Actor } from "./actor.server";
import { loadPortfolio } from "./load";
import { fail, ok, type Result } from "./result";
import type { Db, DecisionKind, DecisionRow, ProposalJson } from "./types";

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

async function nextRef(workspaceId: string): Promise<string> {
  const { data, error } = await supabaseAdmin.from("decisions").select("ref").eq("workspace_id", workspaceId).order("ref", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const last = Number((data?.[0]?.ref ?? "DEC-0000").slice(4));
  return `DEC-${String(last + 1).padStart(4, "0")}`;
}

async function readDecision(db: Db, id: string): Promise<DecisionRow | null> {
  const { data, error } = await db.from("v_decisions").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as DecisionRow | null) ?? null;
}

/** The figures a proposal rests on, taken from today's data by the server, never from the browser. */
async function snapshotFor(db: Db, actor: Actor, merchantId: string) {
  const portfolio = await loadPortfolio(db, actor.workspaceId);
  const view = portfolio.merchants.find((v) => v.m.id === merchantId);
  if (!view) return null;
  const e = view.exposure;
  return {
    portfolio,
    view,
    snapshot: {
      ...view.inputs,
      ead: e.ead,
      uncovered: e.uncovered,
      expectedLoss: e.expectedLoss,
      targetReserve: e.targetReserve,
      avgDailyCardSales30: view.payout.avgDailyCardSales30,
      avgDailyRefunds30: view.payout.avgDailyRefunds30,
    },
  };
}

/** Creates a draft, or updates a draft or returned proposal. The snapshot is refreshed to today's data. */
export async function saveDecision(db: Db, actor: Actor, input: SaveDecisionInput): Promise<Result<{ id: string; ref: string }>> {
  if (!mayPropose(actor, input.kind)) return fail("forbidden");
  const snap = await snapshotFor(db, actor, input.merchantId);
  if (!snap) return fail("not_found");
  const today = todayUtc();
  const values = {
    kind: input.kind,
    proposal: input.proposal as unknown as NonNullable<Json>,
    evidence_ids: input.evidenceIds,
    reason: input.reason.trim() || null,
    snapshot_date: today,
    snapshot: snap.snapshot as unknown as Json,
    dispute_id: input.disputeId ?? null,
    ai_draft_id: input.aiDraftId ?? null,
    maker_id: actor.id,
    maker_name: actor.name,
    rel: false,
  };
  if (input.id) {
    const existing = await readDecision(db, input.id);
    if (!existing || existing.merchant_id !== input.merchantId) return fail("not_found");
    if (existing.status !== "Draft" && existing.status !== "Returned") return fail("invalid");
    const { error } = await supabaseAdmin
      .from("decisions")
      .update({ ...values, status: "Draft", checker_id: null, checker_name: null, review_reason: null, decided_at: null, submitted_at: null, created_at: existing.created_at })
      .eq("id", input.id)
      .eq("workspace_id", actor.workspaceId);
    if (error) return fail("failed", { detail: error.message });
    await audit(actor, { action: "decision.updated", entity: "decision", entityId: existing.ref, merchantId: input.merchantId, before: { proposal: existing.proposal, snapshot_date: existing.snapshot_date, status: existing.status }, after: { proposal: input.proposal, snapshot_date: today, status: "Draft" }, reason: values.reason });
    return ok({ id: input.id, ref: existing.ref });
  }
  const ref = await nextRef(actor.workspaceId);
  const { data, error } = await supabaseAdmin
    .from("decisions")
    .insert({ ...values, workspace_id: actor.workspaceId, merchant_id: input.merchantId, ref, status: "Draft" })
    .select("id")
    .single();
  if (error || !data) return fail("failed", error ? { detail: error.message } : {});
  await audit(actor, { action: "decision.created", entity: "decision", entityId: ref, merchantId: input.merchantId, after: { status: "Draft", kind: input.kind, proposal: input.proposal }, reason: values.reason });
  return ok({ id: data.id, ref });
}

async function blocksFor(db: Db, actor: Actor, d: DecisionRow, phase: "submit" | "approve", reviewReason?: string): Promise<Block[] | null> {
  const [merchant, evidence, draft, settings] = await Promise.all([
    db.from("merchants").select("legal_form").eq("id", d.merchant_id).maybeSingle(),
    db.from("evidence").select("ref").eq("merchant_id", d.merchant_id),
    d.ai_draft_id ? db.from("ai_drafts").select("text, edited_text, status").eq("id", d.ai_draft_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    db.from("v_settings").select("key, value").eq("workspace_id", actor.workspaceId),
  ]);
  if (merchant.error || evidence.error || draft.error || settings.error || !merchant.data) return null;
  const { thresholdsFromSettings } = await import("@/lib/risk");
  const t = thresholdsFromSettings((settings.data ?? []).map((s) => ({ key: s.key ?? "", value: Number(s.value) })));
  const draftText = draft.data && draft.data.status !== "rejected" ? (draft.data.edited_text ?? draft.data.text) : null;
  return checkDecision(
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
      validEvidenceIds: new Set((evidence.data ?? []).map((e) => e.ref)),
      validFields: FIELDS,
      citedEvidenceIds: d.evidence_ids,
    },
    t,
  );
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
  const d = await readDecision(db, id);
  if (!d) return fail("not_found");
  if (!mayPropose(actor, d.kind)) return fail("forbidden");
  if (d.status !== "Draft" && d.status !== "Returned") return fail("invalid");
  const blocks = await blocksFor(db, actor, d, "submit");
  if (!blocks) return fail("failed");
  if (blocks.length > 0) {
    await logBlocked(actor, d, "submit", blocks);
    return fail("blocked", { blocks });
  }
  const { error } = await supabaseAdmin
    .from("decisions")
    .update({ status: "Submitted", maker_id: actor.id, maker_name: actor.name, rel: false, snapshot_date: d.snapshot_date, created_at: d.created_at, submitted_at: new Date().toISOString(), checker_id: null, checker_name: null, review_reason: null, decided_at: null })
    .eq("id", id)
    .eq("workspace_id", actor.workspaceId);
  if (error) return fail("failed", { detail: error.message });
  await audit(actor, { action: "decision.submitted", entity: "decision", entityId: d.ref, merchantId: d.merchant_id, before: { status: d.status }, after: { status: "Submitted", evidence: d.evidence_ids }, reason: d.reason });
  return ok({ ref: d.ref });
}

function toProposal(p: ProposalJson): Proposal | null {
  if ("type" in p) return p.type === "fixed" ? { kind: "fixed", amount: p.amount } : { kind: "rolling", percentage: p.percentage, daysHeld: p.daysHeld };
  if ("monthlySalesLimit" in p) return { kind: "limit", monthlySalesLimit: p.monthlySalesLimit };
  if ("days" in p) return { kind: "payout_delay", days: p.days };
  return null;
}

/** Writes what an approved decision changes. Simulated: no money moves, a reserve is a number in a table. */
async function applyApproved(db: Db, actor: Actor, d: DecisionRow): Promise<{ before: unknown; after: unknown }> {
  const p = d.proposal;
  if (d.kind === "close_account") {
    const { error } = await supabaseAdmin.from("merchants").update({ status: "closed" }).eq("id", d.merchant_id);
    if (error) throw new Error(error.message);
    return { before: { merchant_status: "active" }, after: { merchant_status: "closed" } };
  }
  if (d.kind === "dispute_reply" && d.dispute_id && "action" in p) {
    const accept = p.action === "accept_loss";
    const { error } = await supabaseAdmin
      .from("disputes")
      .update(accept ? { status: "accepted", outcome: "lost" } : { status: "ready_to_send" })
      .eq("id", d.dispute_id);
    if (error) throw new Error(error.message);
    return { before: { dispute_status: "open" }, after: { dispute_status: accept ? "accepted" : "ready_to_send" } };
  }
  if (d.kind === "score_override" && "band" in p) {
    const { data: latest, error: readError } = await db.from("v_score_results").select("*").eq("merchant_id", d.merchant_id).order("scored_on", { ascending: false }).limit(1).maybeSingle();
    if (readError || !latest) throw new Error(readError?.message ?? "no score to override");
    // The override is recorded on the latest score result; the audit event keeps the before and after.
    const { error } = await supabaseAdmin.from("score_results").update({ override_band: p.band satisfies Band, override_reason: d.reason }).eq("id", latest.id ?? "");
    if (error) throw new Error(error.message);
    return { before: { band: latest.override_band ?? latest.band }, after: { band: p.band, override: true } };
  }
  const proposal = toProposal(p);
  if (!proposal) return { before: null, after: null };
  const snap = await snapshotFor(db, actor, d.merchant_id);
  if (!snap) throw new Error("merchant not found");
  const effect = proposalEffect(snap.view.inputs, snap.view.payout, proposal, snap.portfolio.thresholds);
  const current = snap.view.reserve;
  const next = {
    workspace_id: actor.workspaceId,
    merchant_id: d.merchant_id,
    type: proposal.kind === "rolling" ? "rolling" : (current?.type ?? "fixed"),
    percentage: proposal.kind === "rolling" ? proposal.percentage : (current?.percentage ?? 0),
    days_held: proposal.kind === "rolling" ? proposal.daysHeld : (current?.days_held ?? 0),
    balance: Math.round(effect.reserveAfter * 100) / 100,
    payout_delay_days: proposal.kind === "payout_delay" ? proposal.days : (current?.payout_delay_days ?? 0),
    monthly_sales_limit: proposal.kind === "limit" ? proposal.monthlySalesLimit : (current?.monthly_sales_limit ?? null),
    updated_at: new Date().toISOString(),
  };
  if (proposal.kind === "fixed") next.type = "fixed";
  const { error } = await supabaseAdmin.from("reserves").upsert(next, { onConflict: "merchant_id" });
  if (error) throw new Error(error.message);
  return {
    before: { reserve: current?.balance ?? 0, uncovered: effect.before.uncovered, expected_loss: effect.before.expectedLoss },
    after: { reserve: next.balance, uncovered: effect.after.uncovered, expected_loss: effect.after.expectedLoss, payout_delay_days: next.payout_delay_days, monthly_sales_limit: next.monthly_sales_limit },
  };
}

export async function reviewDecision(db: Db, actor: Actor, id: string, action: "approve" | "return" | "reject", reason: string): Promise<Result<{ ref: string }>> {
  const d = await readDecision(db, id);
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
  const { error } = await supabaseAdmin
    .from("decisions")
    // Seed rows keep dates relative to the demo clock; once a person acts on one, its dates are fixed.
    .update({ status, checker_id: actor.id, checker_name: actor.name, review_reason: reason.trim(), decided_at: new Date().toISOString(), rel: false, snapshot_date: d.snapshot_date, created_at: d.created_at, submitted_at: d.submitted_at })
    .eq("id", id)
    .eq("workspace_id", actor.workspaceId)
    .eq("status", "Submitted");
  if (error) return fail("failed", { detail: error.message });
  let change: { before: unknown; after: unknown } = { before: null, after: null };
  if (action === "approve") change = await applyApproved(db, actor, d);
  await audit(actor, {
    action: d.kind === "score_override" && action === "approve" ? "score.override_approved" : `decision.${status.toLowerCase()}`,
    entity: "decision",
    entityId: d.ref,
    merchantId: d.merchant_id,
    before: { status: "Submitted", ...(change.before as object | null) },
    after: { status, ...(change.after as object | null) },
    reason: reason.trim(),
  });
  return ok({ ref: d.ref });
}

export async function addEvidence(db: Db, actor: Actor, input: { disputeId: string; type: string; datedOn: string; text: string }): Promise<Result<{ ref: string }>> {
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
  const { data: last, error: lastError } = await supabaseAdmin.from("evidence").select("ref").eq("workspace_id", actor.workspaceId).order("ref", { ascending: false }).limit(1);
  if (lastError) return fail("failed", { detail: lastError.message });
  const ref = `EV-${String(Number((last?.[0]?.ref ?? "EV-0000").slice(3)) + 1).padStart(4, "0")}`;
  const { error } = await supabaseAdmin.from("evidence").insert({
    id: crypto.randomUUID(),
    workspace_id: actor.workspaceId,
    merchant_id: dispute.merchant_id,
    dispute_id: dispute.id,
    ref,
    type: input.type,
    dated_on: storedDate,
    rel: dispute.rel,
    text: input.text.trim(),
  });
  if (error) return fail("failed", { detail: error.message });
  await audit(actor, { action: "dispute.evidence_added", entity: "dispute", entityId: dispute.ref, merchantId: dispute.merchant_id, after: { evidence: ref, type: input.type, dated_on: input.datedOn } });
  return ok({ ref });
}

export async function markDisputeSent(db: Db, actor: Actor, disputeId: string): Promise<Result<{ ref: string }>> {
  if (!canWorkDisputes(actor)) return fail("forbidden");
  const { data: dispute, error: readError } = await db.from("disputes").select("id, merchant_id, ref, status, workspace_id").eq("id", disputeId).maybeSingle();
  if (readError || !dispute || dispute.workspace_id !== actor.workspaceId) return fail("not_found");
  if (dispute.status !== "ready_to_send") return fail("invalid");
  const { error } = await supabaseAdmin.from("disputes").update({ status: "sent", sent_at: new Date().toISOString(), sent_by_name: actor.name }).eq("id", disputeId);
  if (error) return fail("failed", { detail: error.message });
  await audit(actor, { action: "dispute.sent", entity: "dispute", entityId: dispute.ref, merchantId: dispute.merchant_id, before: { status: "ready_to_send" }, after: { status: "sent" } });
  return ok({ ref: dispute.ref });
}

export async function updateSetting(db: Db, actor: Actor, key: string, value: number, reason: string): Promise<Result<null>> {
  if (actor.role !== "owner") return fail("forbidden");
  const { data: current, error: readError } = await db.from("settings").select("value").eq("workspace_id", actor.workspaceId).eq("key", key).maybeSingle();
  if (readError || !current) return fail("not_found");
  const { error } = await supabaseAdmin.from("settings").update({ value, checked_on: todayUtc(), rel: false }).eq("workspace_id", actor.workspaceId).eq("key", key);
  if (error) return fail("failed", { detail: error.message });
  await audit(actor, { action: "setting.changed", entity: "setting", entityId: key, before: { value: Number(current.value) }, after: { value }, reason });
  return ok(null);
}
