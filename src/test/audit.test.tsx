import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { AuditTimeline, byDay } from "@/components/desk/AuditTimeline";
import { I18nProvider } from "@/i18n";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import type { AuditRow } from "@/lib/desk/types";
import { generate } from "../../scripts/seed/generate";

const row = (x: Partial<AuditRow>) => ({ id: 1, workspace_id: "w", at: "2026-12-22T09:12:00Z", actor_id: "a", actor_name: "Inès Carvalho", actor_role: "risk_analyst", action: "decision.created", entity: "decision", entity_id: "DEC-0016", merchant_id: null, before: null, after: null, reason: null, ...x }) as unknown as AuditRow;
const show = (rows: AuditRow[]) => render(<I18nProvider><AuditTimeline rows={rows} /></I18nProvider>);

it("says what changed in plain words, with the reason beside it", () => {
  show([
    row({ id: 1, after: { status: "Draft", kind: "reserve", proposal: { type: "fixed", amount: 20000 } }, reason: "The target is not met." } as never),
    row({ id: 2, action: "setting.approved", entity: "setting", entity_id: "nw_act", before: { value: 0.01 }, after: { value: 0.009 } } as never),
    row({ id: 3, action: "decision.blocked", after: { attempted: "submit", blocks: ["stale_snapshot"], detail: [{ age: 9, max: 7 }] } } as never),
  ]);
  expect(screen.getByText("Fixed reserve of €20,000")).toBeInTheDocument();
  expect(screen.getByText("The target is not met.")).toBeInTheDocument();
  expect(screen.getByText("1.00% → 0.90%")).toBeInTheDocument();
  expect(screen.getByText("“Northwind act line”")).toBeInTheDocument();
  expect(screen.getByText(/The data snapshot is 9 days old/)).toBeInTheDocument();
});

it("no entry in the seed data shows raw code", () => {
  const { container } = show(generate("2026-12-22").audit.map((a, i) => row({ id: i, action: a.action, entity: a.entity, entity_id: a.entityRef, before: a.before, after: a.after, reason: a.reason } as never)));
  // Every action has its own sentence and a full stop.
  expect(container.textContent).not.toMatch(/[{}[\]_]|block\.|undefined/);
});

it("reads as a sentence: who did what to which decision", () => {
  const { container } = show([row({ action: "decision.approved", actor_name: "Tomasz Wrona", actor_role: "risk_lead" }), row({ id: 2, action: "decision.blocked", after: { attempted: "approve", blocks: ["same_person"], detail: [{}] } } as never)]);
  expect(container.textContent).toContain("Tomasz Wrona approved DEC-0016.");
  expect(container.textContent).toContain("Inès Carvalho tried to approve DEC-0016 and was refused.");
});

it("every action the app can log has a sentence in both languages", () => {
  for (const d of [en, fr]) {
    const did = d.audit.did as Record<string, string>;
    for (const action of Object.keys(en.audit.action)) {
      const keys = action === "decision.blocked" ? ["decision_blocked_submit", "decision_blocked_approve"] : [action.replace(".", "_")];
      for (const k of keys) expect(did[k], k).toContain("{what}");
    }
  }
});

it("groups the entries of one day, in the order given", () => {
  const at = (id: number, x: string) => row({ id, at: x });
  expect(byDay([at(3, "2026-12-23T09:00:00Z"), at(2, "2026-12-23T08:00:00Z"), at(1, "2026-12-20T08:00:00Z")]).map((d) => [d.day, d.rows.length])).toEqual([["2026-12-23", 2], ["2026-12-20", 1]]);
});
