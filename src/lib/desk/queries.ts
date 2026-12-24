import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { addDays, todayUtc } from "@/lib/format";
import { loadAudit, loadDaily, loadDecisions, loadDisputes, loadDrafts, loadEvidence, loadPortfolio, loadSettingChanges } from "./load";
import type { Db } from "./types";

const db = supabase as unknown as Db;
const STALE = 60_000;

export const portfolioQuery = (ws: string) => queryOptions({ queryKey: ["portfolio", ws], queryFn: () => loadPortfolio(db, ws), staleTime: STALE });
export const disputesQuery = (ws: string) => queryOptions({ queryKey: ["disputes", ws], queryFn: () => loadDisputes(db, ws), staleTime: STALE });
export const evidenceQuery = (ws: string) => queryOptions({ queryKey: ["evidence", ws], queryFn: () => loadEvidence(db, ws), staleTime: STALE });
export const decisionsQuery = (ws: string) => queryOptions({ queryKey: ["decisions", ws], queryFn: () => loadDecisions(db, ws), staleTime: STALE });
export const draftsQuery = (ws: string) => queryOptions({ queryKey: ["drafts", ws], queryFn: () => loadDrafts(db, ws), staleTime: STALE });
export const auditQuery = (ws: string) => queryOptions({ queryKey: ["audit", ws], queryFn: () => loadAudit(db, ws), staleTime: STALE });
export const settingChangesQuery = (ws: string) => queryOptions({ queryKey: ["setting-changes", ws], queryFn: () => loadSettingChanges(db, ws), staleTime: STALE });
export const dailyQuery = (merchantId: string) =>
  queryOptions({ queryKey: ["daily", merchantId], queryFn: () => loadDaily(db, merchantId, addDays(todayUtc(), -90)), staleTime: STALE });
