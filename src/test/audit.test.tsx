import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { AuditList } from "@/components/desk/parts";
import { I18nProvider } from "@/i18n";
import type { AuditRow } from "@/lib/desk/types";
import { generate } from "../../scripts/seed/generate";

const row = (x: Partial<AuditRow>) => ({ id: 1, workspace_id: "w", at: "2026-12-22T09:12:00Z", actor_id: "a", actor_name: "Inès Carvalho", actor_role: "risk_analyst", action: "decision.created", entity: "decision", entity_id: "DEC-0016", merchant_id: null, before: null, after: null, reason: null, ...x }) as unknown as AuditRow;
const show = (rows: AuditRow[]) => render(<I18nProvider><AuditList rows={rows} /></I18nProvider>);

it("says what changed in plain words, with the reason beside it", () => {
  show([
    row({ id: 1, after: { status: "Draft", kind: "reserve", proposal: { type: "fixed", amount: 20000 } }, reason: "The target is not met." } as never),
    row({ id: 2, action: "setting.approved", entity: "setting", entity_id: "nw_act", before: { value: 0.01 }, after: { value: 0.009 } } as never),
    row({ id: 3, action: "decision.blocked", after: { attempted: "submit", blocks: ["stale_snapshot"], detail: [{ age: 9, max: 7 }] } } as never),
  ]);
  expect(screen.getByText("Fixed reserve of €20,000")).toBeInTheDocument();
  expect(screen.getByText("The target is not met.")).toBeInTheDocument();
  expect(screen.getByText("1.00% → 0.90%")).toBeInTheDocument();
  expect(screen.getByText("Northwind act line")).toBeInTheDocument();
  expect(screen.getByText(/The data snapshot is 9 days old/)).toBeInTheDocument();
});

it("no entry in the seed data shows raw code", () => {
  const { container } = show(generate("2026-12-22").audit.map((a, i) => row({ id: i, action: a.action, entity: a.entity, entity_id: a.entityRef, before: a.before, after: a.after, reason: a.reason } as never)));
  expect(container.textContent).not.toMatch(/[{}[\]_]|block\.|undefined/);
});
