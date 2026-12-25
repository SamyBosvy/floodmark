import type { QueryClient } from "@tanstack/react-query";
import { translate, type Locale } from "@/i18n";
import { addDays, todayUtc } from "@/lib/format";
import { CAUSE_SHARE, SCAM_CHECKS, isNewMerchant, type CheckAnswer, type ScamTrigger, MAX_BULK_LOSSES, SOURCE_FIELDS, analyseDraft, ce3Text, checkCe3, causesOf, checkDecision, checkEvidence, measuresFor, nextMonth, planProgress, planState, type PlanState, scoreOf, type Block, type Ce3Input, type Flag, type Marks, type StepEvent } from "@/lib/risk";
import type { SaveDecisionInput } from "./decisions.server";
import { approvedReserve, figuresOf, reviewEntry } from "./effects";
import { closureStepEntry, closuresOf, isOver, openDisputeValue, planClosureEntry, stageOf, withReserveOf, type PlanClosureInput, type StepClosureInput } from "./closure-log";
import { creditReviews, decideEntry, submitEntry, type DecideCreditInput, type SubmitCreditInput } from "./credit-log";
import { endsWith, stateOf, stepEntry, stepsByDispute } from "./dispute-steps";
import { draftSources } from "./figures";
import { auditQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, merchantYearQuery, portfolioQuery, portfolioTrendQuery, settingChangesQuery } from "./queries";
import { fail, ok, type Result } from "./result";
import { agreeEntry, handlersOf, qualityOf, scoreEntry, type QualityInput } from "./quality-log";
import { planFor } from "./review-plan";
import { exampleCandidates, merchantDisputes, planStepEntry, plansOf, startOf, startPlanEntry, type ExampleCandidate, type PlanStepInput, type StartPlanInput } from "./remediation-log";
import { openScamEntry, scamCasesOf, scamStepEntry, setAsideEntry, type OpenScamInput, type ScamAnswers, type StepScamInput } from "./scam-log";
import { raiseReason, raisesOf } from "./raises";
import { SANDBOX_QUERIES, sandbox, withSandbox } from "./sandbox";
import { DEMO_PEOPLE, demoDesk, makerOf, permissions, type Desk } from "./session";
import { changeEntry, doneEntry, noteEntry, taskEntry, tasksOf, type AddTaskInput, type ChangeTaskInput } from "./task-log";
import { LOCKING_STATUSES, type AiDraftRow, type AuditRow, type DecisionRow, type DisputeRow, type DraftKind, type EvidenceRow, type ProposalJson } from "./types";

/**
 * The desk's actions for a demo visitor. They follow the same steps, the same shared rules and the same log wording as
 * the server's own (decisions.server.ts), but change only this tab's memory. Nothing here can reach the database.
 */
export interface DemoContext {
  qc: QueryClient;
  desk: Desk;
}
const FIELDS = new Set(SOURCE_FIELDS);
const me = (c: DemoContext) => c.desk.userId ?? "demo";
const now = () => new Date().toISOString();

async function read(c: DemoContext) {
  const ws = c.desk.workspaceId;
  const [portfolio, decisions, disputes, evidence, drafts, settingChanges] = await Promise.all([
    c.qc.ensureQueryData(portfolioQuery(ws)),
    c.qc.ensureQueryData(decisionsQuery(ws)),
    c.qc.ensureQueryData(disputesQuery(ws)),
    c.qc.ensureQueryData(evidenceQuery(ws)),
    c.qc.ensureQueryData(draftsQuery(ws)),
    c.qc.ensureQueryData(settingChangesQuery(ws)),
  ]);
  return { portfolio, decisions, disputes, evidence, drafts, settingChanges };
}

/** Records a change with its log entry, and lays it over whatever the screens have loaded. */
function commit(c: DemoContext, entry: Pick<AuditRow, "action" | "entity" | "entity_id"> & Partial<AuditRow>, edit: Parameters<typeof sandbox.change>[0] = () => {}) {
  sandbox.change((x) => {
    edit(x);
    const id = Math.max(1_000_000_000, ...x.audit.map((a) => a.id)) + 1;
    x.audit = [{ id, at: now(), actor_id: me(c), actor_name: c.desk.name, actor_role: c.desk.role, merchant_id: null, before: null, after: null, reason: null, ...entry }, ...x.audit];
  });
  refresh(c.qc, c.desk.workspaceId);
}
function refresh(qc: QueryClient, ws: string) {
  for (const q of SANDBOX_QUERIES) qc.setQueryData([q, ws], (old: unknown) => (old === undefined ? undefined : withSandbox(q, ws, old)));
}

/** Forgets the visitor's changes and loads the public demo data again. */
export async function resetSandbox(qc: QueryClient) {
  sandbox.reset();
  await qc.invalidateQueries();
}

const nextRef = (prefix: string, refs: string[]) => `${prefix}-${String(Math.max(0, ...refs.map((r) => Number(r.slice(prefix.length + 1)) || 0)) + 1).padStart(4, "0")}`;
const mayPropose = (c: DemoContext, kind: DecisionRow["kind"]) => (kind === "dispute_reply" ? permissions(c.desk).disputes : permissions(c.desk).propose);

async function saveDecision(c: DemoContext, input: SaveDecisionInput): Promise<Result<{ id: string; ref: string }>> {
  if (!mayPropose(c, input.kind)) return fail("forbidden");
  const { portfolio, decisions } = await read(c);
  const view = portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  const old = input.id ? decisions.find((d) => d.id === input.id) : undefined;
  if (input.id && (!old || (old.status !== "Draft" && old.status !== "Returned"))) return fail("invalid");
  const reason = input.reason.trim() || null;
  const row: DecisionRow = {
    id: old?.id ?? crypto.randomUUID(),
    ref: old?.ref ?? nextRef("DEC", decisions.map((d) => d.ref)),
    merchant_id: input.merchantId,
    dispute_id: input.disputeId ?? null,
    ai_draft_id: input.aiDraftId ?? null,
    rel: false,
    kind: input.kind,
    proposal: input.proposal,
    evidence_ids: input.evidenceIds,
    snapshot_date: view.metrics.last_loaded_at?.slice(0, 10) ?? "1970-01-01",
    snapshot: figuresOf(view),
    reason,
    maker_id: me(c),
    maker_name: c.desk.name,
    checker_id: null,
    checker_name: null,
    status: "Draft",
    review_reason: null,
    created_at: old?.created_at ?? now(),
    submitted_at: null,
    decided_at: null,
  };
  commit(
    c,
    old
      ? { action: "decision.updated", entity: "decision", entity_id: row.ref, merchant_id: row.merchant_id, before: { proposal: old.proposal, status: old.status }, after: { proposal: row.proposal, status: "Draft" }, reason }
      : { action: "decision.created", entity: "decision", entity_id: row.ref, merchant_id: row.merchant_id, after: { status: "Draft", kind: row.kind, proposal: row.proposal }, reason },
    (x) => x.decisions.set(row.id, row),
  );
  return ok({ id: row.id, ref: row.ref });
}

async function blocksFor(c: DemoContext, d: DecisionRow, phase: "submit" | "approve", reviewReason?: string): Promise<Block[]> {
  const { portfolio, disputes, evidence, drafts } = await read(c);
  const view = portfolio.merchants.find((v) => v.m.id === d.merchant_id);
  const own = evidence.filter((e) => e.merchant_id === d.merchant_id);
  const draft = drafts.find((x) => x.id === d.ai_draft_id);
  const blocks = checkDecision(
    {
      phase,
      snapshotDate: d.snapshot_date,
      today: portfolio.today,
      makerId: phase === "submit" ? me(c) : makerOf(c.desk, d),
      checkerId: phase === "approve" ? me(c) : null,
      isSoleTrader: view?.m.legal_form === "sole_trader",
      humanReason: d.reason,
      reviewReason: reviewReason ?? null,
      draftText: draft && draft.status !== "rejected" ? (draft.edited_text ?? draft.text) : null,
      draftSnapshotDate: draft?.snapshot_date ?? null,
      draftFigures: draft ? draftSources(draft, own, portfolio.thresholds, d.proposal) : undefined,
      validEvidenceIds: new Set(own.map((e) => e.ref)),
      validFields: FIELDS,
      citedEvidenceIds: d.evidence_ids,
    },
    portfolio.thresholds,
  );
  if ("action" in d.proposal && d.proposal.action === "reply") {
    const dispute = disputes.find((x) => x.id === d.dispute_id);
    const items = evidence.filter((e) => e.dispute_id === d.dispute_id).map((e) => ({ type: e.type, date: e.dated_on }));
    if (!dispute || !checkEvidence(dispute.reason, items, dispute.payment_date).canReply) blocks.push({ code: "unknown_evidence", detail: { ids: "Required dispute evidence is missing or dated before the payment" } });
  }
  return blocks;
}
function logBlocked(c: DemoContext, d: DecisionRow, attempted: string, blocks: Block[]) {
  commit(c, { action: "decision.blocked", entity: "decision", entity_id: d.ref, merchant_id: d.merchant_id, before: { status: d.status }, after: { attempted, blocks: blocks.map((b) => b.code), detail: blocks.map((b) => b.detail) } });
}

async function submitDecision(c: DemoContext, input: { id: string }): Promise<Result<{ ref: string }>> {
  const d = (await read(c)).decisions.find((x) => x.id === input.id);
  if (!d) return fail("not_found");
  if (!mayPropose(c, d.kind)) return fail("forbidden");
  if (d.status !== "Draft" && d.status !== "Returned") return fail("invalid");
  const blocks = await blocksFor(c, d, "submit");
  if (blocks.length) {
    logBlocked(c, d, "submit", blocks);
    return fail("blocked", { blocks });
  }
  const next: DecisionRow = { ...d, status: "Submitted", maker_id: me(c), maker_name: c.desk.name, rel: false, submitted_at: now(), checker_id: null, checker_name: null, review_reason: null, decided_at: null };
  commit(c, { action: "decision.submitted", entity: "decision", entity_id: d.ref, merchant_id: d.merchant_id, before: { status: d.status }, after: { status: "Submitted", evidence: d.evidence_ids }, reason: d.reason }, (x) => x.decisions.set(d.id, next));
  return ok({ ref: d.ref });
}

async function reviewDecision(c: DemoContext, input: { id: string; action: "approve" | "return" | "reject"; reason: string }): Promise<Result<{ ref: string }>> {
  if (!permissions(c.desk).review) return fail("forbidden");
  const { decisions, disputes, portfolio } = await read(c);
  const d = decisions.find((x) => x.id === input.id);
  if (!d) return fail("not_found");
  if (d.status !== "Submitted") return fail("invalid");
  let blocks = await blocksFor(c, d, "approve", input.reason);
  if (input.action !== "approve") blocks = blocks.filter((b) => b.code === "same_person" || b.code === "review_reason_missing");
  if (blocks.length) {
    logBlocked(c, d, input.action, blocks);
    return fail("blocked", { blocks });
  }
  const status = input.action === "approve" ? "Approved" : input.action === "return" ? "Returned" : "Rejected";
  const reason = input.reason.trim();
  const view = portfolio.merchants.find((v) => v.m.id === d.merchant_id);
  const approved = status === "Approved" ? d.proposal : null;
  const terms = approved && view ? approvedReserve(view, approved, portfolio.thresholds, portfolio.today) : null;
  const effect = terms ?? (approved && "action" in approved ? (approved.action === "close_account" ? { merchant_status: "closed" } : { dispute_action: approved.action }) : approved);
  commit(
    c,
    { action: `decision.${status.toLowerCase()}`, entity: "decision", entity_id: d.ref, merchant_id: d.merchant_id, before: { status: d.status, effect: terms ? (view?.reserve ?? null) : null }, after: { status, effect }, reason },
    (x) => {
      x.decisions.set(d.id, { ...d, status, checker_id: me(c), checker_name: c.desk.name, review_reason: reason, decided_at: now(), rel: false });
      if (!approved || !view) return;
      if (terms) {
        const { build_days: days, ...kept } = terms;
        const base = view.reserve ?? { id: crypto.randomUUID(), merchant_id: d.merchant_id };
        x.reserves.set(d.merchant_id, { ...base, ...kept, updated_at: now(), full_on: days > 0 ? addDays(portfolio.today, days) : null, balance: days > 0 ? kept.balance : kept.target_balance });
      } else if ("band" in approved) {
        if (view.score) x.scores.set(view.score.id, { ...view.score, override_band: approved.band, override_reason: d.reason });
      } else if ("action" in approved) {
        const dispute = disputes.find((r) => r.id === d.dispute_id);
        if (approved.action === "close_account") x.merchants.set(d.merchant_id, "closed");
        else if (dispute) x.disputes.set(dispute.id, approved.action === "accept_loss" ? { ...dispute, status: "accepted", outcome: "lost" } : { ...dispute, status: "ready_to_send" });
      }
    },
  );
  return ok({ ref: d.ref });
}

async function recordReview(c: DemoContext, input: { merchantId: string; note: string; nextOn: string }): Promise<Result<{ next: string }>> {
  if (!permissions(c.desk).propose) return fail("forbidden");
  const { portfolio, decisions } = await read(c);
  const [log, trends] = await Promise.all([c.qc.ensureQueryData(auditQuery(c.desk.workspaceId)), c.qc.ensureQueryData(portfolioTrendQuery(c.desk.workspaceId))]);
  const view = portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  const plan = planFor(view, portfolio.today, decisions, log, trends?.find((x) => x.merchant_id === view.m.id));
  const entry = reviewEntry(view, input.nextOn, portfolio.today, plan.triggers);
  if (!entry || input.note.trim().length < 10) return fail("invalid");
  commit(c, { action: entry.action, entity: entry.entity, entity_id: entry.entityId, merchant_id: entry.merchantId, after: entry.after, reason: input.note.trim() });
  return ok({ next: input.nextOn });
}

type Entry = { action: string; entity: string; entityId: string; merchantId: string; before?: object; after?: object; reason?: string | null };
const log = (c: DemoContext, e: Entry) => commit(c, { action: e.action, entity: e.entity, entity_id: e.entityId, merchant_id: e.merchantId, before: (e.before ?? null) as AuditRow["before"], after: (e.after ?? null) as AuditRow["after"], reason: e.reason ?? null });
const findTask = async (c: DemoContext, id: string) => tasksOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((x) => x.id === id);

async function addNote(c: DemoContext, input: { merchantId: string; note: string }): Promise<Result<null>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const view = (await read(c)).portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  if (input.note.trim().length < 3) return fail("invalid");
  log(c, noteEntry(view.m, input.note));
  return ok(null);
}
async function addTask(c: DemoContext, input: AddTaskInput): Promise<Result<{ owner: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const { portfolio } = await read(c);
  const owner = DEMO_PEOPLE.find((x) => x.id === input.ownerId);
  if (!owner || !portfolio.merchants.some((v) => v.m.id === input.merchantId)) return fail("not_found");
  const entry = input.title.trim().length < 3 ? null : taskEntry(crypto.randomUUID(), input, owner, portfolio.today);
  if (!entry) return fail("invalid");
  log(c, entry);
  return ok({ owner: owner.name });
}
async function changeTask(c: DemoContext, input: ChangeTaskInput): Promise<Result<{ owner: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const task = await findTask(c, input.taskId);
  const owner = DEMO_PEOPLE.find((x) => x.id === input.ownerId);
  if (!task || !owner) return fail("not_found");
  const entry = changeEntry(task, owner, input.dueOn, (await read(c)).portfolio.today);
  if (!entry) return fail("invalid");
  log(c, entry);
  return ok({ owner: owner.name });
}
async function finishTask(c: DemoContext, input: { taskId: string }): Promise<Result<null>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const task = await findTask(c, input.taskId);
  if (!task) return fail("not_found");
  const entry = doneEntry(task);
  if (!entry) return fail("invalid");
  log(c, entry);
  return ok(null);
}

async function acceptLosses(c: DemoContext, input: { ids: string[]; reason: string }): Promise<Result<{ done: string[]; failed: number }>> {
  const out = { done: [] as string[], failed: 0 };
  for (const id of input.ids.slice(0, MAX_BULK_LOSSES)) {
    const { disputes, decisions } = await read(c);
    const d = disputes.find((x) => x.id === id);
    const free = d?.status === "open" && !decisions.some((x) => x.dispute_id === id && x.status === "Submitted");
    const saved = free ? await saveDecision(c, { merchantId: d.merchant_id, kind: "dispute_reply", proposal: { action: "accept_loss", disputeRef: d.ref }, evidenceIds: [], reason: input.reason, disputeId: id }) : null;
    const sent = saved?.ok ? await submitDecision(c, { id: saved.data.id }) : null;
    if (sent?.ok) out.done.push(sent.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}
async function sendRaises(c: DemoContext, input: { merchantIds: string[]; locale: Locale }): Promise<Result<{ done: string[]; failed: number }>> {
  if (!permissions(c.desk).propose) return fail("forbidden");
  const { portfolio, decisions } = await read(c);
  const trends = await c.qc.ensureQueryData(portfolioTrendQuery(c.desk.workspaceId));
  const ready = new Map(raisesOf(portfolio, trends ?? [], decisions).filter((x) => !x.byHand).map((x) => [x.v.m.id, x]));
  const out = { done: [] as string[], failed: 0 };
  for (const id of input.merchantIds.slice(0, MAX_BULK_LOSSES)) {
    const x = ready.get(id);
    const saved = x ? await saveDecision(c, { merchantId: id, kind: "reserve", proposal: x.proposal, evidenceIds: [], reason: raiseReason(x, input.locale) }) : null;
    const sent = saved?.ok ? await submitDecision(c, { id: saved.data.id }) : null;
    if (sent?.ok) out.done.push(sent.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}
async function approveLosses(c: DemoContext, input: { ids: string[]; reason: string }): Promise<Result<{ done: string[]; failed: number }>> {
  const out = { done: [] as string[], failed: 0 };
  for (const id of input.ids.slice(0, MAX_BULK_LOSSES)) {
    const res = await reviewDecision(c, { id, action: "approve", reason: input.reason });
    if (res.ok) out.done.push(res.data.ref);
    else out.failed += 1;
  }
  return ok(out);
}

async function fileEvidence(c: DemoContext, input: { disputeId: string; type: string; datedOn: string; text: string }): Promise<Result<{ ref: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const { disputes, evidence } = await read(c);
  const d = disputes.find((x) => x.id === input.disputeId);
  if (!d) return fail("not_found");
  if (input.datedOn > addDays(todayUtc(), 1)) return fail("invalid");
  const row: EvidenceRow = { id: crypto.randomUUID(), merchant_id: d.merchant_id, dispute_id: d.id, ref: nextRef("EV", evidence.map((e) => e.ref)), type: input.type, dated_on: input.datedOn, text: input.text.trim() };
  commit(c, { action: "dispute.evidence_added", entity: "dispute", entity_id: d.ref, merchant_id: d.merchant_id, after: { evidence: row.ref, type: row.type, dated_on: row.dated_on } }, (x) => x.evidence.set(row.id, row));
  return ok({ ref: row.ref });
}

const addEvidence = async (c: DemoContext, input: { disputeId: string; type: string; datedOn: string; text: string }): Promise<Result<{ ref: string }>> => (input.type === "purchase_history" ? fail("invalid") : fileEvidence(c, input));
async function addPurchaseHistory(c: DemoContext, input: { disputeId: string } & Ce3Input): Promise<Result<{ ref: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const d = (await read(c)).disputes.find((x) => x.id === input.disputeId);
  if (!d) return fail("not_found");
  if (d.status !== "open" || checkCe3(d, input).length > 0) return fail("invalid");
  return fileEvidence(c, { disputeId: d.id, type: "purchase_history", datedOn: todayUtc(), text: ce3Text(input) });
}

async function markSent(c: DemoContext, input: { disputeId: string }): Promise<Result<{ ref: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const d = (await read(c)).disputes.find((x) => x.id === input.disputeId);
  if (d?.status !== "ready_to_send") return fail("invalid");
  commit(c, { action: "dispute.sent", entity: "dispute", entity_id: d.ref, merchant_id: d.merchant_id, before: { status: "ready_to_send" }, after: { status: "sent" } }, (x) => x.disputes.set(d.id, { ...d, status: "sent", sent_at: now(), sent_by_name: c.desk.name }));
  return ok({ ref: d.ref });
}

async function recordStep(c: DemoContext, input: { disputeId: string; step: StepEvent; note: string }): Promise<Result<{ ref: string }>> {
  if (!permissions(c.desk).disputes) return fail("forbidden");
  const d = (await read(c)).disputes.find((x) => x.id === input.disputeId);
  if (!d) return fail("not_found");
  const state = stateOf(d, stepsByDispute(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))));
  const entry = stepEntry(d, state, input.step, permissions(c.desk).review);
  if ("refused" in entry) return fail(entry.refused);
  if (input.note.trim().length < 10) return fail("invalid");
  const end = endsWith(input.step);
  commit(c, { action: entry.action, entity: entry.entity, entity_id: entry.entityId, merchant_id: entry.merchantId, after: entry.after, reason: input.note.trim() }, (x) => {
    if (end) x.disputes.set(d.id, { ...d, status: "closed", outcome: end });
  });
  return ok({ ref: d.ref });
}

const scamWho = (c: DemoContext) => ({ id: me(c), mayWork: permissions(c.desk).propose, mayReview: permissions(c.desk).review });
const scamCases = async (c: DemoContext) => scamCasesOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId)));
async function openScam(c: DemoContext, input: OpenScamInput): Promise<Result<{ id: string }>> {
  const { portfolio: p } = await read(c);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const days = input.trigger === "approval" ? await c.qc.ensureQueryData(merchantYearQuery(v.m.id, p.today)) : [];
  const id = crypto.randomUUID();
  const entry = openScamEntry(id, scamWho(c), v, await scamCases(c), input, days, p.today, now());
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id });
}
async function setAsideScam(c: DemoContext, input: { merchantId: string; reason: string }): Promise<Result<null>> {
  const { portfolio: p } = await read(c);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const entry = setAsideEntry(scamWho(c), v, input.reason, await c.qc.ensureQueryData(merchantYearQuery(v.m.id, p.today)), p.today);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok(null);
}
async function stepScam(c: DemoContext, input: StepScamInput): Promise<Result<{ id: string }>> {
  const { portfolio: p } = await read(c);
  const x = (await scamCases(c)).find((y) => y.id === input.caseId);
  const v = p.merchants.find((y) => y.m.id === x?.merchantId);
  if (!x || !v) return fail("not_found");
  const entry = scamStepEntry(scamWho(c), v, x, input, now());
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id: x.id });
}

/** Four made-up alerts at different points of the clock, laid on demo merchants by the desk's own rules. */
export async function loadScamExamples(c: DemoContext, locale: Locale): Promise<string | null> {
  if (c.desk.mode !== "demo") return null;
  const { portfolio: p } = await read(c);
  const say = (key: string) => translate(locale, key);
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  // Shops that live from selling at a distance: a restaurant or a roofer would make no sense here.
  const online = p.active.filter((v) => ["online_courses", "subscriptions", "electronics"].includes(v.m.sector) && v.metrics.online_count_30 >= 100 && !v.cardTesting.alert).sort((a, b) => b.m.onboarded_on.localeCompare(a.m.onboarded_on));
  const used = new Set<string>();
  const pick = (fits: (v: (typeof online)[number]) => boolean) => {
    const v = online.find((x) => !used.has(x.m.id) && fits(x));
    if (v) used.add(v.m.id);
    return v;
  };
  const young = (v: (typeof online)[number]) => isNewMerchant(v.m.onboarded_on, p.today);
  const [analyst, other, lead] = [demoDesk("risk_analyst"), { ...demoDesk("risk_lead"), userId: "example-analyst", name: "Mina Haddad", role: "risk_analyst" as const }, demoDesk("risk_lead")];
  const all = (x: CheckAnswer) => Object.fromEntries(SCAM_CHECKS.map((k) => [k, x])) as ScamAnswers;
  const plan: Array<{ v: (typeof online)[number] | undefined; trigger: ScamTrigger; met: number; steps: Array<[hours: number, who: Desk, input: Record<string, unknown>]> }> = [
    { v: pick(young), trigger: "type56", met: 69.5, steps: [] },
    { v: pick((v) => !young(v)), trigger: "letter", met: 30, steps: [[26, analyst, { step: "start" }]] },
    { v: pick(young), trigger: "chargebacks", met: 120, steps: [[110, other, { step: "start" }], [40, other, { step: "finding", result: "scam", kind: "purchase", answers: { ...all("concern"), identity: "ok" }, reason: say("scam.ex.scam") }]] },
    { v: pick((v) => v.m.sector === "electronics"), trigger: "provider", met: 288, steps: [[208, analyst, { step: "start" }], [180, analyst, { step: "finding", result: "legit", kind: null, answers: { ...all("ok"), customers: "concern" }, reason: say("scam.ex.legit") }], [160, lead, { step: "confirm", reason: say("scam.ex.legitDecision") }]] },
  ];
  let first: string | null = null;
  for (const x of plan) {
    if (!x.v) continue;
    const id = crypto.randomUUID();
    const as = (d: Desk) => ({ ...c, desk: d });
    const put = (d: Desk, entry: ReturnType<typeof openScamEntry>) => {
      if ("refused" in entry) throw new Error(`example refused: ${x.trigger}`);
      log(as(d), entry);
    };
    put(analyst, openScamEntry(id, scamWho(as(analyst)), x.v, await scamCases(c), { merchantId: x.v.m.id, trigger: x.trigger, metAt: ago(x.met), note: say("scam.ex.note") }, [], p.today, ago(x.met - 1)));
    for (const [hours, d, input] of x.steps) put(d, scamStepEntry(scamWho(as(d)), x.v, (await scamCases(c)).find((y) => y.id === id)!, { caseId: id, ...input } as StepScamInput, ago(hours)));
    first ??= id;
  }
  return first;
}

const planner = (c: DemoContext) => ({ id: me(c), mayWork: permissions(c.desk).disputes, mayReview: permissions(c.desk).review });
async function startPlan(c: DemoContext, input: StartPlanInput): Promise<Result<{ id: string }>> {
  const { portfolio: p, disputes } = await read(c);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const running = plansOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).some((x) => x.merchantId === v.m.id && !x.ended);
  const start = startOf(await c.qc.ensureQueryData(merchantYearQuery(v.m.id, p.today)), merchantDisputes(disputes, v.m.id), p.today);
  const id = crypto.randomUUID();
  const entry = startPlanEntry(id, planner(c), v, running, input, start, p.today, p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id });
}
async function stepPlan(c: DemoContext, input: PlanStepInput): Promise<Result<{ id: string }>> {
  const { portfolio: p, disputes } = await read(c);
  const plan = plansOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((x) => x.id === input.planId);
  const v = p.merchants.find((x) => x.m.id === plan?.merchantId);
  if (!plan || !v) return fail("not_found");
  const entry = planStepEntry(planner(c), v, plan, input, await c.qc.ensureQueryData(merchantYearQuery(v.m.id, p.today)), disputes, p.today, p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id: plan.id });
}

/**
 * Two plans begun some months ago, so there is something to measure: one that works and one that does not. The demo's
 * dates move forward every day, so which merchants fit changes too. They are looked for each time, and only shown once
 * the desk's own rule agrees. The plan is made up; the months are counted from the demo's data.
 */
export async function loadPlanExamples(c: DemoContext, locale: Locale): Promise<string | null> {
  if (c.desk.mode !== "demo") return null;
  const { portfolio: p, disputes } = await read(c);
  const desk = demoDesk("disputes_specialist");
  const { works, fails } = exampleCandidates(p.active.map((v) => v.m.id), disputes, p.today, p.thresholds);
  let first: string | null = null;
  const load = async (list: ExampleCandidate[], want: readonly PlanState[], done: number) => {
    for (const x of list.slice(0, 6)) {
      const v = p.active.find((y) => y.m.id === x.merchantId);
      if (!v) continue;
      const days = await c.qc.ensureQueryData(merchantYearQuery(v.m.id, p.today));
      const mine = merchantDisputes(disputes, v.m.id);
      const until = mine.filter((d) => d.opened_on <= x.on);
      const terms = { first: nextMonth(x.on.slice(0, 7)), length: 3, start: startOf(days.filter((d) => d.day <= x.on), until, x.on) };
      if (Math.max(terms.start.visa, terms.start.mastercard) < p.thresholds.nwWatch || !want.includes(planState(planProgress(terms, days, mine, p.today, p.thresholds)).state)) continue;
      const causes = causesOf(until, x.on).filter((k) => k.share >= CAUSE_SHARE).map((k) => k.reason);
      const measures = measuresFor(causes).filter((k) => k !== "name").slice(0, 5).map((key, i) => ({ key, due: addDays(x.on, 7 + i * 7) }));
      const id = crypto.randomUUID();
      const put = (action: string, after: object, reason: string | null) => log({ ...c, desk }, { action, entity: "remediation", entityId: v.m.name, merchantId: v.m.id, after: { plan: id, ...after }, reason });
      put("remediation.started", { on: x.on, ...terms, causes, measures, lang: v.m.country === "FR" || v.m.country === "BE" ? "fr" : "en" }, translate(locale, "plan.exampleNote"));
      for (const m of measures.slice(0, done)) put("remediation.measure", { on: addDays(m.due, -2), measure: m.key }, null);
      first ??= id;
      return;
    }
  };
  await load(fails, ["off"], 1);
  await load(works, ["on", "solved"], 9);
  return first;
}

const closer = (c: DemoContext) => ({ id: me(c), mayPropose: permissions(c.desk).propose, mayReview: permissions(c.desk).review });
async function planClosure(c: DemoContext, input: PlanClosureInput): Promise<Result<{ id: string }>> {
  const { portfolio: p, disputes } = await read(c);
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const running = closuresOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((x) => x.merchantId === v.m.id && !isOver(stageOf(withReserveOf(x, v, p.today), v, p.today, openDisputeValue(disputes, v.m.id))));
  const id = crypto.randomUUID();
  const entry = planClosureEntry(id, closer(c), v, running, input, p.today);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id });
}
/** `on` lets a demo visitor act on a later date, because a closure takes months. The server ignores it. */
async function stepClosure(c: DemoContext, input: StepClosureInput & { on?: string }): Promise<Result<{ id: string }>> {
  const { portfolio: p, disputes } = await read(c);
  const x = closuresOf(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((k) => k.id === input.closureId);
  const v = p.merchants.find((k) => k.m.id === x?.merchantId);
  if (!x || !v) return fail("not_found");
  const entry = closureStepEntry(closer(c), v, x, input, input.on && input.on > p.today ? input.on : p.today, openDisputeValue(disputes, v.m.id));
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id: x.id });
}

async function submitCredit(c: DemoContext, input: SubmitCreditInput): Promise<Result<{ id: string }>> {
  if (!permissions(c.desk).propose) return fail("forbidden");
  const p = (await read(c)).portfolio;
  const v = p.merchants.find((x) => x.m.id === input.merchantId);
  if (!v) return fail("not_found");
  const id = crypto.randomUUID();
  const entry = submitEntry(id, v, creditReviews(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((r) => r.merchantId === v.m.id), input, p.today, p.thresholds);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id });
}
async function decideCredit(c: DemoContext, input: DecideCreditInput): Promise<Result<{ id: string }>> {
  const r = creditReviews(await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId))).find((x) => x.id === input.reviewId);
  const v = (await read(c)).portfolio.merchants.find((x) => x.m.id === r?.merchantId);
  if (!r || !v) return fail("not_found");
  const entry = decideEntry({ id: me(c), mayDecide: permissions(c.desk).review }, v, r, input);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ id: r.id });
}

async function scoreCase(c: DemoContext, input: QualityInput): Promise<Result<{ ref: string }>> {
  return quality(c, "score", input);
}
async function agreeCase(c: DemoContext, input: QualityInput): Promise<Result<{ ref: string }>> {
  return quality(c, "agree", input);
}
async function quality(c: DemoContext, kind: "score" | "agree", input: QualityInput): Promise<Result<{ ref: string }>> {
  const { disputes, decisions } = await read(c);
  const audit = await c.qc.ensureQueryData(auditQuery(c.desk.workspaceId));
  const d = disputes.find((x) => x.id === input.disputeId);
  if (!d) return fail("not_found");
  const can = permissions(c.desk);
  const who = { id: me(c), name: c.desk.name, mayScore: can.propose, mayAgree: can.review };
  const rec = qualityOf(audit).get(d.ref);
  const entry = kind === "score" ? scoreEntry(who, d, rec, handlersOf(d, decisions, audit), input.marks, input.note) : agreeEntry(who, d, rec, input.marks, input.note);
  if ("refused" in entry) return fail(entry.refused);
  log(c, entry);
  return ok({ ref: d.ref });
}

/** Made-up marks by the demo's two reviewers, so the results have something to show. Demo only, and only in this tab. */
export function loadQualityExamples(c: DemoContext, sample: ReadonlyArray<{ d: DisputeRow; flags: readonly Flag[]; calibrate: boolean }>, locale: Locale) {
  if (c.desk.mode !== "demo") return;
  const [analyst, lead] = [demoDesk("risk_analyst"), demoDesk("risk_lead")];
  const note = translate(locale, "quality.exampleNote");
  const put = (desk: Desk, action: string, d: DisputeRow, marks: Marks) => {
    const agreed = action === "quality.agreed";
    log({ ...c, desk }, { action, entity: "dispute", entityId: d.ref, merchantId: d.merchant_id, after: agreed ? { marks, score: scoreOf(marks).total } : { marks, note }, ...(agreed ? { reason: note } : {}) });
  };
  const met: Marks = { decision: "met", evidence: "met", time: "met", record: "met", privacy: "met" };
  const view = (x: { flags: readonly Flag[] }, i: number): Marks => ({ ...met, ...(x.flags.includes("gave_up_with_evidence") ? { decision: "missed" as const } : {}), ...(x.flags.includes("replied_without_evidence") ? { evidence: "missed" as const } : {}), ...(i % 4 === 1 ? { record: "partly" as const } : {}), ...(i === 6 ? { privacy: "missed" as const } : {}) });
  const other = (m: Marks): Marks => ({ ...m, record: m.record === "met" ? "partly" : "met", evidence: m.evidence === "missed" ? "partly" : m.evidence });
  const colleague = c.desk.userId === lead.userId ? analyst : lead;
  // Of the calibration cases: one agreed, one the same, one waiting for the lead, the others for the visitor's own marks.
  sample.filter((x) => x.calibrate).forEach((x, i) => {
    const m = view(x, i);
    if (i > 2) return put(colleague, "quality.scored", x.d, m);
    put(analyst, "quality.scored", x.d, m);
    put(lead, "quality.scored", x.d, i === 1 ? m : other(m));
    if (i === 0) put(lead, "quality.agreed", x.d, m);
  });
  sample.filter((x) => !x.calibrate).slice(0, 10).forEach((x, i) => put(i % 2 ? analyst : lead, "quality.scored", x.d, view(x, i)));
}

async function proposeSetting(c: DemoContext, input: { key: string; value: number; reason: string }): Promise<Result<null>> {
  if (!permissions(c.desk).review) return fail("forbidden");
  const { portfolio, settingChanges } = await read(c);
  const s = portfolio.settings.find((x) => x.key === input.key);
  if (!s || s.value === input.value) return fail("invalid");
  if (settingChanges.some((x) => x.key === input.key)) return fail("pending");
  const id = crypto.randomUUID();
  commit(c, { action: "setting.proposed", entity: "setting", entity_id: s.key, before: { value: s.value }, after: { value: input.value }, reason: input.reason.trim() }, (x) =>
    x.settingChanges.set(id, { id, key: s.key, old_value: s.value, new_value: input.value, reason: input.reason.trim(), maker_id: me(c), maker_name: c.desk.name, status: "Submitted", created_at: now() }),
  );
  return ok(null);
}
async function reviewSetting(c: DemoContext, input: { id: string; approve: boolean; reason: string }): Promise<Result<null>> {
  if (!permissions(c.desk).review) return fail("forbidden");
  const change = (await read(c)).settingChanges.find((x) => x.id === input.id);
  if (!change) return fail("invalid");
  if (makerOf(c.desk, change) === me(c)) return fail("blocked", { blocks: [{ code: "same_person", detail: {} }] });
  commit(
    c,
    { action: input.approve ? "setting.approved" : "setting.rejected", entity: "setting", entity_id: change.key, before: { value: change.old_value }, after: { value: input.approve ? change.new_value : change.old_value }, reason: input.reason.trim() },
    (x) => {
      x.settingChanges.set(change.id, { ...change, status: input.approve ? "Approved" : "Rejected" });
      if (input.approve) x.settings.set(change.key, change.new_value);
    },
  );
  return ok(null);
}

/** AI costs money per draft, so the public demo gets the desk's own fallback: a blank template that lists the gaps. */
async function generateDraft(c: DemoContext, input: { kind: DraftKind; merchantId: string; disputeId?: string | undefined; proposal?: ProposalJson | undefined; locale: Locale }): Promise<Result<{ id: string; source: "demo" }>> {
  if (!permissions(c.desk).draft) return fail("forbidden");
  const view = (await read(c)).portfolio.merchants.find((v) => v.m.id === input.merchantId);
  if (!view) return fail("not_found");
  const row: AiDraftRow = {
    id: crypto.randomUUID(), merchant_id: input.merchantId, dispute_id: input.disputeId ?? null, kind: input.kind, text: translate(input.locale, `ai.tpl.${input.kind}`), edited_text: null, cited_evidence_ids: [],
    snapshot_date: view.metrics.last_loaded_at?.slice(0, 10) ?? "1970-01-01", snapshot: figuresOf(view), status: "pending", source: "template", created_by_name: c.desk.name, created_at: now(),
  };
  commit(c, { action: "ai_draft.created", entity: "ai_draft", entity_id: view.m.name, merchant_id: row.merchant_id, after: { kind: row.kind, source: "template" } }, (x) => x.drafts.set(row.id, row));
  return ok({ id: row.id, source: "demo" });
}
async function resolveDraft(c: DemoContext, input: { id: string; action: "accept" | "edit" | "reject"; editedText?: string | undefined }): Promise<Result<null>> {
  if (!permissions(c.desk).draft) return fail("forbidden");
  const { drafts, decisions, evidence, portfolio } = await read(c);
  const d = drafts.find((x) => x.id === input.id);
  if (!d) return fail("not_found");
  if (decisions.some((x) => x.ai_draft_id === d.id && LOCKING_STATUSES.includes(x.status))) return fail("locked");
  const own = evidence.filter((e) => e.merchant_id === d.merchant_id);
  const ids = new Set(own.map((e) => e.ref));
  const text = input.editedText?.trim() ?? "";
  if (input.action === "accept" && !analyseDraft(d.edited_text ?? d.text, ids, FIELDS, draftSources(d, own, portfolio.thresholds)).ok) return fail("uncited");
  if (input.action === "edit" && !text) return fail("invalid");
  const next: AiDraftRow = input.action === "accept" ? { ...d, status: "accepted" } : input.action === "reject" ? { ...d, status: "rejected" } : { ...d, status: "edited", edited_text: text, cited_evidence_ids: analyseDraft(text, ids, FIELDS).citedEvidenceIds };
  commit(c, { action: `ai_draft.${next.status}`, entity: "ai_draft", entity_id: d.kind, merchant_id: d.merchant_id, before: { status: d.status }, after: { status: next.status } }, (x) => x.drafts.set(d.id, next));
  return ok(null);
}

export const DEMO_ACTIONS = { recordReview, addPurchaseHistory, addNote, addTask, changeTask, finishTask, saveDecision, submitDecision, reviewDecision, acceptLosses, approveLosses, addEvidence, markSent, recordStep, scoreCase, agreeCase, submitCredit, decideCredit, planClosure, stepClosure, startPlan, stepPlan, openScam, setAsideScam, stepScam, sendRaises, proposeSetting, reviewSetting, generateDraft, resolveDraft };
