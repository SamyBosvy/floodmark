import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { translate } from "@/i18n";
import { DEMO_ACTIONS as demo, resetSandbox } from "@/lib/desk/sandbox-actions";
import { sandbox, withSandbox } from "@/lib/desk/sandbox";
import type { Portfolio } from "@/lib/desk/portfolio";
import { auditQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, settingChangesQuery } from "@/lib/desk/queries";
import { demoDesk } from "@/lib/desk/session";
import { DEMO_WORKSPACE_ID as WS, type AuditRow, type DecisionRow, type DemoRole, type DisputeRow, type EvidenceRow } from "@/lib/desk/types";
import { portfolio } from "./desk-fixture";

const dispute = (id: string, over: Partial<DisputeRow> = {}): DisputeRow => ({ id, merchant_id: "fjord", ref: `DP-${id}`, network: "visa", type: "dispute", reason: "duplicate", amount: 12, payment_date: "2026-11-01", opened_on: "2026-12-01", reply_deadline: "2026-12-30", status: "open", outcome: null, sent_at: null, sent_by_name: null, ...over });
let qc: QueryClient;
const as = (role: DemoRole) => ({ qc, desk: demoDesk(role) });
const get = <T,>(q: { queryKey: readonly unknown[] }) => qc.getQueryData(q.queryKey) as T;
const fjord = () => get<Portfolio>(portfolioQuery(WS)).merchants.find((v) => v.m.id === "fjord")!;
const reserve = { merchantId: "fjord", kind: "reserve", proposal: { type: "fixed", amount: 54000 }, evidenceIds: [], reason: "Exposure grew by a quarter" } as const;
const saved = async (role: DemoRole, input: Parameters<typeof demo.saveDecision>[1] = { ...reserve, evidenceIds: [] }) => {
  const r = await demo.saveDecision(as(role), input);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

beforeEach(() => {
  sandbox.reset();
  // Any request would fail the test: a demo action may not reach the network.
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("network used"); }));
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(portfolioQuery(WS).queryKey, portfolio());
  qc.setQueryData(decisionsQuery(WS).queryKey, []);
  qc.setQueryData(disputesQuery(WS).queryKey, [dispute("1"), dispute("2", { amount: 9 }), dispute("3", { status: "sent" })]);
  for (const q of [evidenceQuery, draftsQuery, auditQuery, settingChangesQuery]) qc.setQueryData(q(WS).queryKey as readonly unknown[], []);
});

describe("the demo works like the desk, in memory", () => {
  it("one role proposes, another approves, and the exposure changes", async () => {
    const before = fjord().exposure.uncovered;
    const { id, ref } = await saved("risk_analyst");
    expect(ref).toBe("DEC-0001");
    expect(await demo.submitDecision(as("risk_analyst"), { id })).toEqual({ ok: true, data: { ref } });
    expect(await demo.reviewDecision(as("risk_analyst"), { id, action: "approve", reason: "Fine" })).toEqual({ ok: false, error: "forbidden" });
    expect((await demo.reviewDecision(as("risk_lead"), { id, action: "approve", reason: "Agreed" })).ok).toBe(true);
    // The reserve fills up from payouts, so the target is set at once and the balance follows.
    expect(fjord().reserve).toMatchObject({ type: "fixed", target_balance: 54000 });
    expect(fjord().reserve!.full_on).not.toBeNull();
    expect(fjord().exposure.uncovered).toBeLessThanOrEqual(before);
    expect(get<AuditRow[]>(auditQuery(WS)).map((a) => [a.action, a.actor_name])).toEqual([
      ["decision.approved", "Tomasz Wrona"], ["decision.submitted", "Inès Carvalho"], ["decision.created", "Inès Carvalho"],
    ]);
  });
  it("nobody approves their own proposal, and the attempt is logged", async () => {
    const { id } = await saved("risk_lead");
    await demo.submitDecision(as("risk_lead"), { id });
    const r = await demo.reviewDecision(as("risk_lead"), { id, action: "approve", reason: "Mine, so yes" });
    expect(r).toMatchObject({ ok: false, error: "blocked", blocks: [{ code: "same_person" }] });
    expect(sandbox.get().audit[0]).toMatchObject({ action: "decision.blocked", actor_name: "Tomasz Wrona" });
    expect(get<DecisionRow[]>(decisionsQuery(WS))[0]!.status).toBe("Submitted");
  });
  it("a role in the demo owns the past work of the person it plays", async () => {
    qc.setQueryData(decisionsQuery(WS).queryKey, [{ id: "old", merchant_id: "fjord", dispute_id: null, ai_draft_id: null, rel: true, ref: "DEC-0011", kind: "reserve", proposal: { type: "fixed", amount: 1 }, evidence_ids: [], snapshot_date: "2026-12-22", snapshot: null, reason: "x", maker_id: "a-uuid", maker_name: "Tomasz Wrona", checker_id: null, checker_name: null, status: "Submitted", review_reason: null, created_at: "2026-12-22T00:00:00Z", submitted_at: null, decided_at: null } satisfies DecisionRow]);
    expect(await demo.reviewDecision(as("risk_lead"), { id: "old", action: "approve", reason: "Agreed" })).toMatchObject({ ok: false, blocks: [{ code: "same_person" }] });
  });
  it("a reply needs its evidence; once added, approved and sent, the dispute moves on", async () => {
    const reply = { merchantId: "fjord", kind: "dispute_reply" as const, proposal: { action: "reply" as const, disputeRef: "DP-1" }, evidenceIds: [], reason: "Two separate orders", disputeId: "1" };
    const { id } = await saved("disputes_specialist", reply);
    expect(await demo.submitDecision(as("disputes_specialist"), { id })).toMatchObject({ ok: false, error: "blocked" });
    await demo.addEvidence(as("disputes_specialist"), { disputeId: "1", type: "transaction_records", datedOn: "2026-11-02", text: "Two orders, two parcels" });
    expect(get<EvidenceRow[]>(evidenceQuery(WS))).toHaveLength(1);
    expect((await demo.submitDecision(as("disputes_specialist"), { id })).ok).toBe(true);
    await demo.reviewDecision(as("risk_lead"), { id, action: "approve", reason: "Good evidence" });
    expect((await demo.markSent(as("disputes_specialist"), { disputeId: "1" })).ok).toBe(true);
    expect(get<DisputeRow[]>(disputesQuery(WS)).find((d) => d.id === "1")).toMatchObject({ status: "sent", sent_by_name: "Aoife Brennan" });
  });
  it("small losses go through together, one decision each", async () => {
    const r = await demo.acceptLosses(as("disputes_specialist"), { ids: ["1", "2", "3"], reason: "Costs more than it recovers" });
    expect(r).toEqual({ ok: true, data: { done: ["DEC-0001", "DEC-0002"], failed: 1 } });
    const again = await demo.acceptLosses(as("disputes_specialist"), { ids: ["1"], reason: "Costs more than it recovers" });
    expect(again).toEqual({ ok: true, data: { done: [], failed: 1 } });
    const ids = get<DecisionRow[]>(decisionsQuery(WS)).map((d) => d.id);
    expect(await demo.approveLosses(as("risk_lead"), { ids, reason: "Read, all tiny" })).toMatchObject({ ok: true, data: { failed: 0 } });
    expect(get<DisputeRow[]>(disputesQuery(WS)).map((d) => d.status)).toEqual(["accepted", "accepted", "sent"]);
  });
  it("the auditor can change nothing", async () => {
    expect(await demo.saveDecision(as("auditor"), { ...reserve, evidenceIds: [] })).toEqual({ ok: false, error: "forbidden" });
    expect(await demo.addEvidence(as("auditor"), { disputeId: "1", type: "other", datedOn: "2026-11-02", text: "abc" })).toEqual({ ok: false, error: "forbidden" });
    expect(sandbox.get().audit).toEqual([]);
  });
  it("a draft in the demo is the blank template, never a paid AI call", async () => {
    const r = await demo.generateDraft(as("risk_analyst"), { kind: "decision_memo", merchantId: "fjord", locale: "fr" });
    expect(r).toMatchObject({ ok: true, data: { source: "demo" } });
    expect([...sandbox.get().drafts.values()][0]!.text).toBe(translate("fr", "ai.tpl.decision_memo"));
  });
  it("a reset forgets everything, and another workspace is never touched", async () => {
    await saved("risk_analyst");
    expect(withSandbox("decisions", WS, [])).toHaveLength(1);
    expect(withSandbox("decisions", "00000000-0000-4000-8000-0000000000a2", [])).toEqual([]);
    await resetSandbox(qc);
    expect(withSandbox("decisions", WS, [])).toEqual([]);
  });
  it("a sent dispute moves step by step, and its row takes the result at the end", async () => {
    const step = (role: DemoRole, name: Parameters<typeof demo.recordStep>[1]["step"]) => demo.recordStep(as(role), { disputeId: "3", step: name, note: "Seen in the scheme portal" });
    const three = () => get<DisputeRow[]>(disputesQuery(WS)).find((d) => d.id === "3")!;
    expect(await step("disputes_specialist", "ruled_won")).toMatchObject({ error: "invalid" });
    expect((await step("disputes_specialist", "issuer_pushed_back")).ok).toBe(true);
    expect(three().status).toBe("sent");
    expect(await step("disputes_specialist", "we_gave_in")).toMatchObject({ error: "forbidden" });
    expect(await step("auditor", "we_answered")).toMatchObject({ error: "forbidden" });
    expect((await step("risk_lead", "we_gave_in")).ok).toBe(true);
    expect(three()).toMatchObject({ status: "closed", outcome: "lost" });
    expect(await step("risk_lead", "we_answered")).toMatchObject({ error: "invalid" });
    expect(await demo.recordStep(as("risk_lead"), { disputeId: "1", step: "issuer_gave_in", note: "Seen in the scheme portal" })).toMatchObject({ error: "invalid" });
  });
  it("a purchase history is filed only when it meets Visa's rule, and then allows a reply", async () => {
    qc.setQueryData(disputesQuery(WS).queryKey, [dispute("9", { reason: "fraud" }), dispute("8", { reason: "fraud", network: "mastercard" })]);
    const payment = (paidOn: string, bought: string) => ({ paidOn, bought, reportedAsFraud: false });
    const input = { disputeId: "9", payments: [payment("2026-02-01", "Beginner course"), payment("2026-05-01", "Portrait day")] as [ReturnType<typeof payment>, ReturnType<typeof payment>], matches: ["ip" as const, "account" as const], bought: "Editing course" };
    expect(await demo.addPurchaseHistory(as("auditor"), input)).toMatchObject({ error: "forbidden" });
    expect(await demo.addPurchaseHistory(as("disputes_specialist"), { ...input, matches: ["ip"] })).toMatchObject({ error: "invalid" });
    expect(await demo.addPurchaseHistory(as("disputes_specialist"), { ...input, disputeId: "8" })).toMatchObject({ error: "invalid" });
    // The open form cannot be used to get round the check.
    expect(await demo.addEvidence(as("disputes_specialist"), { disputeId: "9", type: "purchase_history", datedOn: "2026-12-01", text: "Trust me" })).toMatchObject({ error: "invalid" });
    expect(await demo.addPurchaseHistory(as("disputes_specialist"), input)).toMatchObject({ ok: true });
    const { id } = await saved("disputes_specialist", { merchantId: "fjord", kind: "dispute_reply", proposal: { action: "reply", disputeRef: "DP-9" }, evidenceIds: ["EV-0001"], reason: "The history meets the rule", disputeId: "9" });
    expect((await demo.submitDecision(as("disputes_specialist"), { id })).ok).toBe(true);
  });
});
