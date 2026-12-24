import { fireEvent, screen } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

import { addDays } from "@/lib/format";
import { sandbox } from "@/lib/desk/sandbox";
import type { AiDraftRow, DecisionRow } from "@/lib/desk/types";
import { Route as DecisionsRoute } from "@/routes/_desk.decisions";
import { Route as ProposeRoute } from "@/routes/_desk.propose";
import { openScreen } from "./desk-fixture";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  sandbox.reset();
});

const TODAY = "2026-12-22"; // the day the fixture portfolio is read
const decision = (over: Partial<DecisionRow>): DecisionRow => ({
  id: "d1", merchant_id: "fjord", dispute_id: null, ai_draft_id: null, rel: true, ref: "DEC-0016", kind: "reserve", proposal: { type: "fixed", amount: 43200 }, evidence_ids: [], snapshot_date: TODAY, snapshot: null, reason: null,
  maker_id: "ines", maker_name: "Inès Carvalho", checker_id: null, checker_name: null, status: "Draft", review_reason: null, created_at: `${TODAY}T09:00:00Z`, submitted_at: null, decided_at: null, ...over,
});

it("the demo refuses the 11-day-old draft with the real reason", async () => {
  openScreen(DecisionsRoute, "decisions", { decisions: [decision({ snapshot_date: addDays(TODAY, -11) })] }, { id: "d1", tab: "mine" });
  fireEvent.click(await screen.findByText("Submit for review"));
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  const [title, options] = vi.mocked(toast.error).mock.calls[0]!;
  expect(title).toBe("This cannot go ahead");
  expect((options as { description: string }).description).toContain("The data snapshot is 11 days old. The limit is 7 days.");
  expect(await screen.findByRole("alert")).toHaveTextContent("This cannot go ahead");
  expect(sandbox.get().audit.map((a) => [a.action, a.entity_id, a.actor_name])).toEqual([["decision.blocked", "DEC-0016", "Inès Carvalho"]]);
});

it.each([
  ["the decision page", DecisionsRoute, "decisions", { id: "d1", tab: "mine" }],
  ["the calculator", ProposeRoute, "propose", { decision: "d1" }],
] as const)("fresh figures do not hide an old AI memo on %s", async (_name, route, path, search) => {
  const memo = { id: "m1", merchant_id: "fjord", dispute_id: null, kind: "decision_memo", text: "Online sales averaged 3,200 [field:daily_totals.online_sales_30d].", edited_text: null, cited_evidence_ids: [], snapshot_date: addDays(TODAY, -11), snapshot: null, status: "pending", source: "ai", created_by_name: "Inès Carvalho", created_at: `${TODAY}T09:00:00Z` } satisfies AiDraftRow;
  openScreen(route, path, { decisions: [decision({ ai_draft_id: "m1" })], drafts: [memo] }, search);
  fireEvent.click(await screen.findByText("Submit for review"));
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
});

it("a sound proposal is submitted in the visitor's own tab", async () => {
  openScreen(DecisionsRoute, "decisions", { decisions: [decision({})] }, { id: "d1", tab: "mine" });
  fireEvent.click(await screen.findByText("Submit for review"));
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Submitted for review."));
  expect(toast.error).not.toHaveBeenCalled();
});

it("a checker in the demo cannot approve on old data", async () => {
  openScreen(DecisionsRoute, "decisions", { decisions: [decision({ status: "Submitted", snapshot_date: addDays(TODAY, -9) })] }, { id: "d1", tab: "review" }, "risk_lead");
  fireEvent.change(await screen.findByLabelText(/reason/i, { selector: "textarea" }), { target: { value: "Looks right to me" } });
  fireEvent.click(screen.getByText("Approve"));
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(screen.getByText("Return")).toBeEnabled());
  fireEvent.click(screen.getByText("Return"));
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Returned to the maker."));
});

it("one click brings the old draft up to date, and it then passes the checks", async () => {
  const memo = { id: "m1", merchant_id: "fjord", dispute_id: null, kind: "decision_memo", text: "Online sales averaged 3,200 [field:daily_totals.online_sales_30d].", edited_text: null, cited_evidence_ids: [], snapshot_date: addDays(TODAY, -11), snapshot: null, status: "pending", source: "ai", created_by_name: "Inès Carvalho", created_at: `${TODAY}T09:00:00Z` } satisfies AiDraftRow;
  openScreen(ProposeRoute, "propose", { decisions: [decision({ ai_draft_id: "m1", snapshot_date: addDays(TODAY, -11), snapshot: { ead: 86400, targetReserve: 43200 } })], drafts: [memo] }, { decision: "d1" });
  expect(await screen.findByLabelText("Reserve amount")).toHaveValue(43200);
  expect(screen.getByText("€86,400 then, €108,000 today")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Use today's amount (€54,000) and remove the old memo"));
  expect(screen.getByLabelText("Reserve amount")).toHaveValue(54000);
  fireEvent.click(screen.getByText("Submit for review"));
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Submitted for review."));
  expect(toast.error).not.toHaveBeenCalled();
});

it("a true citation next to a wrong amount is marked and refused", async () => {
  const memo = { id: "m1", merchant_id: "fjord", dispute_id: null, kind: "decision_memo", text: "Total exposure is €180,000 [field:exposure.total].", edited_text: null, cited_evidence_ids: [], snapshot_date: TODAY, snapshot: { ead: 100000 }, status: "pending", source: "ai", created_by_name: "Inès Carvalho", created_at: `${TODAY}T09:00:00Z` } satisfies AiDraftRow;
  openScreen(DecisionsRoute, "decisions", { decisions: [decision({ ai_draft_id: "m1" })], drafts: [memo] }, { id: "d1", tab: "mine" });
  expect(await screen.findByText("Not in the cited source: €180,000")).toBeInTheDocument();
  expect(screen.getByText("Total exposure: €100,000 then, €108,000 today")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("The AI draft gives figures its cited sources do not hold: €180,000.");
});

it("an AI memo is locked while its decision is submitted, and open again once returned", async () => {
  const memo = { id: "m1", merchant_id: "fjord", dispute_id: null, kind: "decision_memo", text: "Total exposure is €108,000 [field:exposure.total].", edited_text: null, cited_evidence_ids: [], snapshot_date: TODAY, snapshot: { ead: 108000 }, status: "pending", source: "ai", created_by_name: "Inès Carvalho", created_at: `${TODAY}T09:00:00Z` } satisfies AiDraftRow;
  const both = [decision({ ai_draft_id: "m1", status: "Submitted" }), decision({ id: "d2", ref: "DEC-0017", ai_draft_id: "m2", status: "Returned" })];
  const { go } = openScreen(DecisionsRoute, "decisions", { decisions: both, drafts: [memo, { ...memo, id: "m2" }] }, { id: "d1", tab: "all" });
  expect(await screen.findByText(/Locked: this memo is part of DEC-0016/)).toBeInTheDocument();
  expect(screen.queryByText("Accept")).toBeNull();
  await go({ id: "d2", tab: "all" });
  expect(await screen.findByText("Accept")).toBeEnabled();
});
