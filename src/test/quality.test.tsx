import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { caseStatus, handlersOf, mayScore, monthOf, qualityOf, settledMarks } from "@/lib/desk/quality-log";
import { auditQuery, disputesQuery } from "@/lib/desk/queries";
import { sandbox } from "@/lib/desk/sandbox";
import { demoDesk } from "@/lib/desk/session";
import type { AuditRow, DisputeRow } from "@/lib/desk/types";
import type { Marks } from "@/lib/risk";
import { Route as AuditRoute } from "@/routes/_desk.audit";
import { Route } from "@/routes/_desk.quality";
import { openScreen } from "./desk-fixture";

type DemoRole = Parameters<typeof demoDesk>[0];
beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const dispute = (over: Partial<DisputeRow> = {}): DisputeRow => ({ id: "d1", merchant_id: "fjord", ref: "DP-1", network: "visa", type: "dispute", reason: "duplicate", amount: 40, payment_date: "2026-10-01", opened_on: "2026-10-20", reply_deadline: "2026-11-09", status: "closed", outcome: "won", sent_at: null, sent_by_name: null, ...over });
const met: Marks = { decision: "met", evidence: "met", time: "met", record: "met", privacy: "met" };
const weak: Marks = { ...met, evidence: "missed" };
const NOTE = "The delivery proof was unreadable.";

/** Runs actions as one of the demo's people, on the screen's own data. */
function setup(d = dispute(), role: DemoRole = "risk_analyst", search = {}) {
  const { qc } = openScreen(Route, "quality", { disputes: [d] }, search, role);
  const as = (r: DemoRole) => ({ qc, desk: demoDesk(r) });
  const rec = () => qualityOf(sandbox.get().audit).get("DP-1");
  return { qc, as, rec, score: (r: DemoRole, marks: Marks, note = "") => DEMO_ACTIONS.scoreCase(as(r), { disputeId: "d1", marks, note }), agree: (r: DemoRole, marks: Marks, note = NOTE) => DEMO_ACTIONS.agreeCase(as(r), { disputeId: "d1", marks, note }) };
}

describe("who may mark what", () => {
  it("one mark each, two reviewers at most, and a lead settles the difference", async () => {
    const x = setup();
    expect(await x.score("disputes_specialist", met)).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.score("risk_analyst", weak)).toMatchObject({ ok: false, error: "invalid" }); // no note
    expect(await x.score("risk_analyst", weak, NOTE)).toMatchObject({ ok: true });
    expect(await x.score("risk_analyst", met)).toMatchObject({ ok: false });
    expect(await x.agree("risk_lead", met)).toMatchObject({ ok: false }); // nothing to settle yet
    expect(caseStatus(x.rec(), true)).toBe("second");
    expect(settledMarks(x.rec(), true)).toBeNull();
    expect(await x.score("risk_lead", met)).toMatchObject({ ok: true });
    expect(caseStatus(x.rec(), true)).toBe("settle");
    expect(await x.agree("risk_analyst", met)).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.agree("risk_lead", weak)).toMatchObject({ ok: true });
    expect(await x.agree("risk_lead", met)).toMatchObject({ ok: false });
    expect(settledMarks(x.rec(), true)).toEqual(weak);
  });
  it("nobody marks a case they worked on, or one that is not finished", async () => {
    const who = { id: "u1", name: "Inès Carvalho", mayScore: true, mayAgree: false };
    const step = { id: 1, at: "2026-11-01T10:00:00Z", actor_id: "u1", actor_name: "Inès Carvalho", actor_role: "risk_analyst", action: "dispute.evidence_added", entity: "dispute", entity_id: "DP-1", merchant_id: "fjord", before: null, after: null, reason: null } as AuditRow;
    expect(mayScore(who, dispute(), undefined, handlersOf(dispute(), [], [step]))).toBe("own");
    expect(mayScore({ ...who, id: "u2", name: "Someone" }, dispute(), undefined, handlersOf(dispute(), [], [step]))).toBe("yes");
    expect(mayScore(who, dispute({ status: "open" }), undefined, handlersOf(dispute(), [], []))).toBe("open");
    const sent = dispute({ status: "sent", sent_by_name: "Inès Carvalho", sent_at: "2026-10-30T09:00:00Z" });
    expect(await setup(sent).score("risk_analyst", met)).toMatchObject({ ok: false, error: "forbidden" });
    expect(monthOf(sent)).toBe("2026-10");
  });
  it("one reviewer is enough outside calibration, and two equal ones settle it", () => {
    const s = (byId: string, marks: Marks) => ({ byId, by: byId, at: "", marks, note: "" });
    expect(settledMarks({ scores: [s("a", met)], agreed: null }, false)).toEqual(met);
    expect(settledMarks({ scores: [s("a", met), s("b", met)], agreed: null }, true)).toEqual(met);
    expect(settledMarks({ scores: [s("a", met), s("b", weak)], agreed: null }, false)).toBeNull();
  });
});

it("marks a case on screen, and shows the result only afterwards", async () => {
  const x = setup();
  expect(await screen.findByText("Shown once you have marked it")).toBeInTheDocument();
  const save = screen.getByRole("button", { name: "Record the marks" });
  for (const c of ["Right decision", "Evidence", "On time", "Clear record", "Data protection"]) fireEvent.click(within(screen.getByRole("group", { name: c })).getByLabelText(c === "Evidence" ? "Partly" : "Met"));
  expect(screen.getByText("Score so far: 88 of 100")).toBeInTheDocument();
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("What should be done differently?"), { target: { value: NOTE } });
  fireEvent.click(save);
  await vi.waitFor(() => expect(x.rec()?.scores[0]).toMatchObject({ by: "Inès Carvalho", note: NOTE, marks: { evidence: "partly" } }));
  expect(await screen.findByText("Won")).toBeInTheDocument();
});

it("hides the first reviewer's marks and note from the second, in the log too", async () => {
  const x = setup(dispute(), "risk_lead");
  await screen.findByText("Shown once you have marked it");
  await x.score("risk_analyst", weak, NOTE);
  expect(await screen.findByText(/One reviewer has marked this case/)).toBeInTheDocument();
  expect(screen.queryByText(new RegExp(NOTE))).toBeNull();
  expect(screen.queryByText(/Fail · /)).toBeNull();
  document.body.innerHTML = "";
  const log = openScreen(AuditRoute, "audit", {}, {}, "risk_lead");
  log.qc.setQueryData(auditQuery(demoDesk("risk_lead").workspaceId).queryKey, sandbox.get().audit);
  expect(await screen.findByText(/for quality/)).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/unreadable|missed|75/i);
});

it("example marks fill the results without touching the finished samples of others", async () => {
  const many = Array.from({ length: 30 }, (_, i) => dispute({ id: `d${i}`, ref: `DP-${i}` }));
  const { qc } = openScreen(Route, "quality", { disputes: many }, { view: "results" });
  fireEvent.click(await screen.findByRole("button", { name: "Load example marks" }));
  expect(await screen.findByText("12 / 20")).toBeInTheDocument();
  expect(screen.getByText("3 cases marked twice")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Load example marks" })).toBeNull();
  expect(qc.getQueryData(disputesQuery(demoDesk("risk_lead").workspaceId).queryKey)).toHaveLength(30);
});
