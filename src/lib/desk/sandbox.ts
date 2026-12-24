import { useSyncExternalStore } from "react";
import { buildPortfolio, type Portfolio } from "./portfolio";
import { DEMO_WORKSPACE_ID, type AiDraftRow, type AuditRow, type DecisionRow, type DisputeRow, type EvidenceRow, type MerchantRow, type ReserveRow, type ScoreRow, type SettingChangeRow } from "./types";

/**
 * What a demo visitor has changed. It lives in this tab's memory only: nothing is sent, nothing is stored, and a
 * reload clears it. The queries lay it over the public demo data, so every screen shows the visitor's own version.
 */
interface Changes {
  decisions: Map<string, DecisionRow>;
  disputes: Map<string, DisputeRow>;
  drafts: Map<string, AiDraftRow>;
  evidence: Map<string, EvidenceRow>;
  audit: AuditRow[];
  reserves: Map<string, ReserveRow>;
  merchants: Map<string, MerchantRow["status"]>;
  scores: Map<string, ScoreRow>;
  settings: Map<string, number>;
  settingChanges: Map<string, SettingChangeRow>;
}
const empty = (): Changes => ({
  decisions: new Map(), disputes: new Map(), drafts: new Map(), evidence: new Map(), audit: [], reserves: new Map(),
  merchants: new Map(), scores: new Map(), settings: new Map(), settingChanges: new Map(),
});

let changes = empty();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export const sandbox = {
  get: () => changes,
  /** Records changes, then tells the screens. */
  change(edit: (c: Changes) => void) {
    changes = { ...changes };
    edit(changes);
    tell();
  },
  reset() {
    changes = empty();
    tell();
  },
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
/** The visitor's log entries, newest first: one per action, so their number is the number of actions. */
export const useSandboxLog = (): AuditRow[] => useSyncExternalStore(subscribe, () => changes.audit, () => changes.audit);

/** Replaces the rows that changed and puts the new ones first. Laying the same changes twice gives the same result. */
function lay<T extends { id: string }>(rows: T[], changed: Map<string, T>): T[] {
  if (changed.size === 0) return rows;
  const known = new Set(rows.map((r) => r.id));
  return [...[...changed.values()].filter((r) => !known.has(r.id)).reverse(), ...rows.map((r) => changed.get(r.id) ?? r)];
}

function layPortfolio(p: Portfolio): Portfolio {
  const c = changes;
  if (!c.reserves.size && !c.merchants.size && !c.scores.size && !c.settings.size) return p;
  return buildPortfolio({
    workspaceId: p.workspaceId,
    today: p.today,
    merchants: p.merchants.map((v) => ({ ...v.m, status: c.merchants.get(v.m.id) ?? v.m.status })),
    metrics: p.merchants.map((v) => v.metrics),
    reserves: p.merchants.flatMap((v) => c.reserves.get(v.m.id) ?? v.reserve ?? []),
    scores: p.merchants.flatMap((v) => v.scoreHistory.map((s) => c.scores.get(s.id) ?? s)),
    settings: p.settings.map((s) => ({ ...s, value: c.settings.get(s.key) ?? s.value })),
  });
}

const LAY: Record<string, (data: never) => unknown> = {
  portfolio: layPortfolio,
  decisions: (rows: DecisionRow[]) => lay(rows, changes.decisions),
  // A dispute is never added, only changed, so the order by deadline stays as it was.
  disputes: (rows: DisputeRow[]) => lay(rows, changes.disputes),
  drafts: (rows: AiDraftRow[]) => lay(rows, changes.drafts),
  evidence: (rows: EvidenceRow[]) => lay(rows, changes.evidence),
  audit: (rows: AuditRow[]) => {
    const mine = new Set(changes.audit.map((a) => a.id));
    return mine.size ? [...changes.audit, ...rows.filter((r) => !mine.has(r.id))] : rows;
  },
  "setting-changes": (rows: SettingChangeRow[]) => lay(rows, changes.settingChanges).filter((r) => r.status === "Submitted"),
};

/** The data of one query with the visitor's changes on top. Any other workspace is returned untouched. */
export function withSandbox<T>(query: string, workspaceId: string, data: T): T {
  const layer = workspaceId === DEMO_WORKSPACE_ID ? LAY[query] : undefined;
  return layer ? (layer(data as never) as T) : data;
}
export const SANDBOX_QUERIES = Object.keys(LAY);
