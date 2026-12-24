import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { addDays, todayUtc } from "@/lib/format";
import { TREND_WEEKS } from "@/lib/risk";
import { loadAudit, loadDaily, loadDecisions, loadDisputes, loadDrafts, loadEvidence, loadPortfolio, loadPortfolioTrend, loadSettingChanges } from "./load";
import { withSandbox } from "./sandbox";
import type { Db } from "./types";

const db = supabase as unknown as Db;
const STALE = 60_000;
/** A healthy request takes about a second. One that hangs is given up on, and Query tries again. */
const GIVE_UP_MS = 10_000;

function timed<T>(load: () => Promise<T>): () => Promise<T> {
  return () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The request took too long.")), GIVE_UP_MS);
    });
    return Promise.race([load(), late]).finally(() => clearTimeout(timer));
  };
}

/**
 * Route loaders call this so that everything a screen needs is requested at once, before the screen renders.
 * Without it each request waits for the one before. Nothing is awaited: the screen shows its placeholder meanwhile.
 */
export function startLoading(qc: QueryClient, ws: string, queries: ReadonlyArray<(ws: string) => { queryKey: readonly unknown[] }>): void {
  for (const q of queries) void qc.prefetchQuery(q(ws));
}

export const portfolioQuery = (ws: string) => queryOptions({ queryKey: ["portfolio", ws], queryFn: timed(async () => withSandbox("portfolio", ws, await loadPortfolio(db, ws))), staleTime: STALE });
export const disputesQuery = (ws: string) => queryOptions({ queryKey: ["disputes", ws], queryFn: timed(async () => withSandbox("disputes", ws, await loadDisputes(db, ws))), staleTime: STALE });
export const evidenceQuery = (ws: string) => queryOptions({ queryKey: ["evidence", ws], queryFn: timed(async () => withSandbox("evidence", ws, await loadEvidence(db, ws))), staleTime: STALE });
export const decisionsQuery = (ws: string) => queryOptions({ queryKey: ["decisions", ws], queryFn: timed(async () => withSandbox("decisions", ws, await loadDecisions(db, ws))), staleTime: STALE });
export const draftsQuery = (ws: string) => queryOptions({ queryKey: ["drafts", ws], queryFn: timed(async () => withSandbox("drafts", ws, await loadDrafts(db, ws))), staleTime: STALE });
export const auditQuery = (ws: string) => queryOptions({ queryKey: ["audit", ws], queryFn: timed(async () => withSandbox("audit", ws, await loadAudit(db, ws))), staleTime: STALE });
export const settingChangesQuery = (ws: string) => queryOptions({ queryKey: ["setting-changes", ws], queryFn: timed(async () => withSandbox("setting-changes", ws, await loadSettingChanges(db, ws))), staleTime: STALE });
/** The trends are extra: a screen shows its figures without waiting for them. */
export const portfolioTrendQuery = (ws: string) => queryOptions({ queryKey: ["portfolio-trend", ws], queryFn: timed(() => loadPortfolioTrend(db, ws)), staleTime: 10 * STALE });
export const merchantYearQuery = (merchantId: string, today: string) =>
  queryOptions({ queryKey: ["merchant-year", merchantId, today], queryFn: timed(() => loadDaily(db, merchantId, addDays(today, -7 * TREND_WEEKS - 30))), staleTime: 10 * STALE });
export const dailyQuery = (merchantId: string) =>
  queryOptions({ queryKey: ["daily", merchantId], queryFn: () => loadDaily(db, merchantId, addDays(todayUtc(), -90)), staleTime: STALE });
