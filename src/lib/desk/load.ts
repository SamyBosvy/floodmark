import { todayUtc } from "@/lib/format";
import { buildPortfolio, type Portfolio } from "./portfolio";
import type {
  AiDraftRow,
  AuditRow,
  DailyRow,
  Db,
  DecisionRow,
  DisputeRow,
  EvidenceRow,
  MerchantRow,
  MetricsRow,
  ReserveRow,
  ScoreRow,
  SettingChangeRow,
  SettingRow,
  TrendRow,
} from "./types";

/** Reads every page of a query: the Data API returns at most 1,000 rows per request. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

function unwrap<T>(res: { data: unknown; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as T;
}

export async function loadPortfolio(db: Db, workspaceId: string): Promise<Portfolio> {
  const [merchants, metrics, reserves, scores, settings] = await Promise.all([
    db.from("v_merchants").select("*").eq("workspace_id", workspaceId).order("name"),
    db.rpc("merchant_metrics", { p_ws: workspaceId }),
    db.from("v_reserves").select("*").eq("workspace_id", workspaceId),
    db.from("v_score_results").select("*").eq("workspace_id", workspaceId).order("id"),
    db.from("v_settings").select("*").eq("workspace_id", workspaceId),
  ]);
  return buildPortfolio({
    workspaceId,
    today: todayUtc(),
    merchants: unwrap<MerchantRow[]>(merchants),
    metrics: unwrap<MetricsRow[]>(metrics),
    reserves: unwrap<ReserveRow[]>(reserves),
    scores: unwrap<ScoreRow[]>(scores),
    settings: unwrap<SettingRow[]>(settings),
  });
}

/** The log says when a reply was sent if the row does not: the example replies are dated there, so their day moves on with the demo. */
export function withSentDates(disputes: DisputeRow[], sent: ReadonlyArray<Pick<AuditRow, "entity_id" | "at" | "actor_name">>): DisputeRow[] {
  const by = new Map(sent.map((r) => [r.entity_id, r]));
  return disputes.map((d) => {
    const entry = d.status === "sent" && !d.sent_at ? by.get(d.ref) : undefined;
    return entry ? { ...d, sent_at: entry.at, sent_by_name: entry.actor_name } : d;
  });
}
export async function loadDisputes(db: Db, workspaceId: string): Promise<DisputeRow[]> {
  const [disputes, sent] = await Promise.all([
    fetchAll<DisputeRow>((from, to) => db.from("v_disputes").select("*").eq("workspace_id", workspaceId).order("reply_deadline").order("id").range(from, to)),
    fetchAll<Pick<AuditRow, "entity_id" | "at" | "actor_name">>((from, to) =>
      db.from("v_audit_events").select("entity_id, at, actor_name").eq("workspace_id", workspaceId).eq("action", "dispute.sent").order("id").range(from, to),
    ),
  ]);
  return withSentDates(disputes, sent);
}
export function loadEvidence(db: Db, workspaceId: string): Promise<EvidenceRow[]> {
  return fetchAll<EvidenceRow>((from, to) => db.from("v_evidence").select("*").eq("workspace_id", workspaceId).order("ref").range(from, to));
}
export function loadDecisions(db: Db, workspaceId: string): Promise<DecisionRow[]> {
  return fetchAll<DecisionRow>((from, to) =>
    db.from("v_decisions").select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).order("id").range(from, to),
  );
}
export function loadDrafts(db: Db, workspaceId: string): Promise<AiDraftRow[]> {
  return fetchAll<AiDraftRow>((from, to) =>
    db.from("v_ai_drafts").select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).order("id").range(from, to),
  );
}
/** An example task has its due day counted from the day of its entry, so it moves on with the demo. */
export function withDueDay(r: AuditRow): AuditRow {
  const after = r.after as Record<string, unknown> | null;
  if (r.action !== "task.added" || typeof after?.["due_in"] !== "number") return r;
  const { due_in: days, ...rest } = after;
  return { ...r, after: { ...rest, due_on: new Date(Date.parse(`${r.at.slice(0, 10)}T00:00:00Z`) + Number(days) * 86_400_000).toISOString().slice(0, 10) } } as AuditRow;
}
export async function loadAudit(db: Db, workspaceId: string): Promise<AuditRow[]> {
  const rows = await fetchAll<AuditRow>((from, to) =>
    db.from("v_audit_events").select("*").eq("workspace_id", workspaceId).order("at", { ascending: false }).order("id", { ascending: false }).range(from, to),
  );
  return rows.map(withDueDay);
}
/** Threshold changes waiting for a second person. */
export async function loadSettingChanges(db: Db, workspaceId: string): Promise<SettingChangeRow[]> {
  return unwrap<SettingChangeRow[]>(await db.from("v_setting_changes").select("*").eq("workspace_id", workspaceId).eq("status", "Submitted").order("created_at"));
}
export function loadDaily(db: Db, merchantId: string, fromDay: string): Promise<DailyRow[]> {
  return fetchAll<DailyRow>((from, to) =>
    db.from("v_daily_totals").select("*").eq("merchant_id", merchantId).gte("day", fromDay).order("day", { ascending: false }).order("id").range(from, to),
  );
}
/** Null when the database does not have the function yet: the trends are then left out. */
export async function loadPortfolioTrend(db: Db, workspaceId: string): Promise<TrendRow[] | null> {
  const { data, error } = await db.rpc("portfolio_trend", { p_ws: workspaceId });
  if (error?.code === "PGRST202") return null;
  return unwrap<TrendRow[]>({ data, error });
}
