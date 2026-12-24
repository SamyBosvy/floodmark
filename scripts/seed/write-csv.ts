/**
 * Writes the synthetic data as CSV files, one per table, for both workspaces.
 * Usage: bun scripts/seed/write-csv.ts <anchor YYYY-MM-DD> <output folder>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { DEMO_WS, LIVE_WS, generate, isoDate, uuidFor, type SeedData } from "./generate";

const anchor = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const outDir = process.argv[3] ?? "/tmp/floodmark-seed";
mkdirSync(outDir, { recursive: true });

type Cell = string | number | boolean | null;
function csv(rows: Cell[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          if (c === null) return "";
          const s = String(c);
          return /[",\n\r]/.test(s) || s === "" ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
}
const pgArray = (items: string[]) => `{${items.join(",")}}`;
const ev = (n: number) => `EV-${String(n).padStart(4, "0")}`;

const files: Record<string, Cell[][]> = {
  workspaces: [["id", "name", "is_demo", "anchor_date"]],
  merchants: [["id", "workspace_id", "rel", "name", "legal_form", "sector", "mcc", "country", "onboarded_on", "kyc_tier", "health_score", "status", "failed_on", "negative_balance", "negative_days_90", "story"]],
  daily_totals: [["workspace_id", "merchant_id", "day", "channel", "payment_count", "sales_eur", "refunds_eur", "failed_payments", "share_delivered_later", "avg_days_to_delivery", "loaded_at", "visa_payments"]],
  disputes: [["id", "workspace_id", "merchant_id", "rel", "ref", "network", "type", "reason", "amount", "payment_date", "opened_on", "reply_deadline", "status", "outcome"]],
  evidence: [["id", "workspace_id", "merchant_id", "dispute_id", "rel", "ref", "type", "dated_on", "text"]],
  reserves: [["id", "workspace_id", "merchant_id", "type", "percentage", "days_held", "balance", "payout_delay_days"]],
  score_results: [["id", "workspace_id", "merchant_id", "rel", "scored_on", "points", "total", "band"]],
  ai_drafts: [["id", "workspace_id", "merchant_id", "rel", "kind", "text", "cited_evidence_ids", "snapshot_date", "snapshot", "status", "source", "created_by", "created_by_name", "created_at"]],
  decisions: [["id", "workspace_id", "merchant_id", "ai_draft_id", "rel", "ref", "kind", "proposal", "evidence_ids", "snapshot_date", "snapshot", "reason", "maker_id", "maker_name", "checker_id", "checker_name", "status", "review_reason", "created_at", "submitted_at", "decided_at"]],
  audit_events: [["workspace_id", "rel", "at", "actor_id", "actor_name", "actor_role", "action", "entity", "entity_id", "merchant_id", "before", "after", "reason"]],
  setting_changes: [["id", "workspace_id", "rel", "key", "old_value", "new_value", "reason", "maker_id", "maker_name", "status", "created_at"]],
  settings: [["workspace_id", "key", "value", "unit", "kind", "source", "checked_on", "rel"]],
};
const add = (table: string, row: Cell[]) => (files[table] as Cell[][]).push(row);

function emit(ws: string, name: string, isDemo: boolean, s: SeedData) {
  const d = (off: number) => isoDate(s.anchor, off);
  // Row ids were first issued under the original workspaces and have not changed since.
  const id = (key: string) => uuidFor(`${ws === DEMO_WS ? "00000000-0000-4000-8000-0000000000d0" : "00000000-0000-4000-8000-0000000000a1"}:${key}`);
  const mid = (i: number) => id(`merchant:${s.merchants[i]?.key}`);
  const person = (key: string) => id(`person:${key}`);
  add("workspaces", [ws, name, isDemo, s.anchor]);
  s.merchants.forEach((m, i) => {
    add("merchants", [mid(i), ws, true, m.name, m.legalForm, m.sector, m.mcc, m.country, d(-m.tenureDays), m.kyc, m.health, m.status, m.status === "failed" ? d(m.endOffset + 1) : null, m.negativeBalance, m.negativeDays90, m.story]);
  });
  for (const t of s.daily) {
    add("daily_totals", [ws, mid(t.merchant), d(t.off), t.channel, t.count, t.sales, t.refunds, t.failed, t.shareLater, t.days, `${d(t.off + 1)}T05:10:00Z`, t.visa]);
  }
  const did = (n: number) => id(`dispute:${n}`);
  for (const x of s.disputes) {
    add("disputes", [did(x.n), ws, mid(x.merchant), true, `DP-${String(x.n).padStart(4, "0")}`, x.network, x.type, x.reason, x.amount, d(x.paymentOff), d(x.openedOff), d(x.deadlineOff), x.status, x.outcome]);
  }
  for (const e of s.evidence) {
    add("evidence", [id(`evidence:${e.n}`), ws, mid(e.merchant), e.dispute ? did(e.dispute) : null, true, ev(e.n), e.type, d(e.off), e.text]);
  }
  for (const r of s.reserves) {
    add("reserves", [id(`reserve:${r.merchant}`), ws, mid(r.merchant), r.type, r.percentage, r.daysHeld, r.balance, r.payoutDelayDays ?? 0]);
  }
  s.scores.forEach((x, k) => {
    add("score_results", [id(`score:${k}`), ws, mid(x.merchant), true, d(x.off), JSON.stringify(x.points), x.total, x.band]);
  });
  const draftId = (n: number) => id(`draft:${n}`);
  for (const a of s.drafts) {
    add("ai_drafts", [draftId(a.n), ws, mid(a.merchant), true, a.kind, a.text, pgArray(a.cited.map(ev)), d(a.snapshotOff), JSON.stringify(a.snapshot), a.status, "ai", person(a.by.key), a.by.name, `${d(a.createdOff)}T10:26:00Z`]);
  }
  for (const x of s.decisions) {
    add("decisions", [
      id(`decision:${x.n}`), ws, mid(x.merchant), x.draft ? draftId(x.draft) : null, true, `DEC-${String(x.n).padStart(4, "0")}`, x.kind,
      JSON.stringify(x.proposal), pgArray(x.evidence.map(ev)), d(x.snapshotOff), x.snapshot ? JSON.stringify(x.snapshot) : null, x.reason,
      person(x.maker.key), x.maker.name, x.checker ? person(x.checker.key) : null, x.checker ? x.checker.name : null, x.status, x.reviewReason,
      `${d(x.createdOff)}T09:12:00Z`, x.status === "Draft" ? null : `${d(x.submittedOff ?? x.createdOff)}T09:40:00Z`, x.decidedOff === null ? null : `${d(x.decidedOff)}T14:05:00Z`,
    ]);
  }
  for (const a of s.audit) {
    add("audit_events", [ws, true, `${d(a.off)}T${a.time}:00Z`, person(a.actor.key), a.actor.name, a.actor.role, a.action, a.entity, a.entityRef, a.merchant === null ? null : mid(a.merchant), a.before === null ? null : JSON.stringify(a.before), a.after === null ? null : JSON.stringify(a.after), a.reason]);
  }
  for (const x of s.settings) add("settings", [ws, x.key, x.value, x.unit, x.kind, x.source, x.checkedOn ?? d(x.checkedOff), x.checkedOn === null]);
  for (const c of s.settingChanges) add("setting_changes", [id(`setting_change:${c.key}`), ws, true, c.key, c.oldValue, c.newValue, c.reason, person(c.maker.key), c.maker.name, "Submitted", `${d(c.createdOff)}T17:10:00Z`]);
}

const data = generate(anchor);
emit(DEMO_WS, "Northwind Payments (demo)", true, data);
emit(LIVE_WS, "Northwind Payments", false, data);
for (const [table, rows] of Object.entries(files)) {
  writeFileSync(`${outDir}/${table}.csv`, csv(rows) + "\n");
  console.log(table, rows.length - 1);
}
