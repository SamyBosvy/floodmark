import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { memoFigures } from "@/lib/desk/memo";
import type { DecisionRow, EvidenceRow } from "@/lib/desk/types";
import { DEFAULT_THRESHOLDS } from "@/lib/risk";
import { Route as MemoRoute } from "@/routes/_desk.memo.$decisionId";
import { openScreen, portfolio } from "./desk-fixture";

const base = { id: "d1", ref: "DEC-0016", merchant_id: "fjord", kind: "reserve", proposal: { type: "fixed", amount: 54000 }, evidence_ids: ["EV-1"], ai_draft_id: null, reason: "Exposure is nine times the reserve.", maker_name: "Inès Carvalho", checker_name: null, review_reason: null, snapshot: null, snapshot_date: "2026-12-22", created_at: "2026-12-22T10:00:00Z", submitted_at: "2026-12-22T11:00:00Z", decided_at: null, status: "Submitted" };
const decision = (x: object) => ({ ...base, ...x }) as unknown as DecisionRow;
const SNAPSHOT = { avgDailyOnlineSales30: 3200, shareDeliveredLater: 0.6, avgDaysToDelivery: 45, cardSales90: 0, disputeValue90: 0, winRate: 0, sales30: 96000, refunds30: 0, negativeBalance: 0, reserveHeld: 12000, band: "D", avgDailyCardSales30: 3200, avgDailyRefunds30: 0, payoutDelayDays: 0 };
const evidence = [{ id: "e1", merchant_id: "fjord", ref: "EV-1", type: "contract", dated_on: "2026-12-01", dispute_id: null, text: "Trips are paid in full at booking." }] as unknown as EvidenceRow[];
const open = (d: DecisionRow) => openScreen(MemoRoute, "memo/d1", { decisions: [d], evidence }, {}, "risk_lead", "memo/$decisionId");

it("shows the reason, the evidence, the effect and both names", async () => {
  open(decision({ status: "Approved", snapshot: SNAPSHOT, checker_name: "Tomasz Wrona", review_reason: "Checked against the contract.", decided_at: "2026-12-22T15:00:00Z" }));
  expect(await screen.findByText("Fixed reserve of €54,000")).toBeInTheDocument();
  expect(screen.getByText("Exposure is nine times the reserve.")).toBeInTheDocument();
  expect(screen.getByText(/Trips are paid in full at booking/)).toBeInTheDocument();
  expect(screen.getByText("Inès Carvalho")).toBeInTheDocument();
  expect(screen.getByText("Tomasz Wrona")).toBeInTheDocument();
  expect(screen.getByText("Checked against the contract.")).toBeInTheDocument();
  // The figures the decision was taken on (86,400 of exposure), not today's 108,000.
  expect(screen.getAllByText("€86,400")).toHaveLength(2);
  expect(screen.getByText("€74,400")).toBeInTheDocument();
  expect(screen.getByText("€32,400")).toBeInTheDocument();
});

it("an open proposal uses today's figures and says nobody has reviewed it", async () => {
  open(decision({}));
  expect(await screen.findByText("Not reviewed yet")).toBeInTheDocument();
  expect(screen.getAllByText("€108,000")).toHaveLength(2);
});

it("an old decision without recorded figures gets none, rather than today's", () => {
  const v = portfolio().active[0];
  expect(memoFigures(decision({ status: "Approved" }), v, "2026-12-22", DEFAULT_THRESHOLDS)).toBeNull();
  // Nor does a payout delay whose record leaves out the delay already in place.
  const { payoutDelayDays: _, ...partial } = SNAPSHOT;
  expect(memoFigures(decision({ status: "Approved", kind: "payout_delay", proposal: { days: 7 }, snapshot: partial }), v, "2026-12-22", DEFAULT_THRESHOLDS)).toBeNull();
});

it("prints in light colours under the decision's own name, then puts the page back", async () => {
  document.documentElement.classList.add("dark");
  document.title = "Decision memo";
  open(decision({}));
  await screen.findByText("Not reviewed yet");
  window.dispatchEvent(new Event("beforeprint"));
  expect(document.title).toBe("Floodmark DEC-0016 fjord");
  expect(document.documentElement).not.toHaveClass("dark");
  window.dispatchEvent(new Event("afterprint"));
  expect(document.title).toBe("Decision memo");
  expect(document.documentElement).toHaveClass("dark");
  document.documentElement.classList.remove("dark");
});
