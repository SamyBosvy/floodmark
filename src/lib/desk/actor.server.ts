import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { AppRole, Db } from "./types";

export interface Actor {
  id: string;
  name: string;
  role: AppRole;
  workspaceId: string;
}
const RANK: AppRole[] = ["owner", "risk_lead", "risk_analyst", "disputes_specialist", "viewer"];

/** Who is calling, read with the caller's own session so row-level security applies. Null when they hold no role. */
export async function getActor(ctx: { supabase: Db; userId: string }): Promise<Actor | null> {
  const [profile, roles] = await Promise.all([
    ctx.supabase.from("profiles").select("display_name, workspace_id").eq("id", ctx.userId).maybeSingle(),
    ctx.supabase.from("user_roles").select("role").eq("user_id", ctx.userId),
  ]);
  if (profile.error || roles.error || !profile.data) return null;
  const held = new Set((roles.data ?? []).map((r) => r.role as AppRole));
  const role = RANK.find((r) => held.has(r));
  if (!role) return null;
  return { id: ctx.userId, name: profile.data.display_name, role, workspaceId: profile.data.workspace_id };
}

export const canPropose = (a: Actor) => a.role === "owner" || a.role === "risk_analyst" || a.role === "risk_lead";
export const canReview = (a: Actor) => a.role === "owner" || a.role === "risk_lead";
export const canWorkDisputes = (a: Actor) => a.role !== "viewer";

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | null;
  merchantId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}
/** Appends one audit event. A failure here is an error for the caller: nothing is logged silently wrong. */
export async function audit(actor: Actor, e: AuditInput): Promise<void> {
  const { error } = await supabaseAdmin.from("audit_events").insert({
    workspace_id: actor.workspaceId,
    actor_id: actor.id,
    actor_name: actor.name,
    actor_role: actor.role,
    action: e.action,
    entity: e.entity,
    entity_id: e.entityId ?? null,
    merchant_id: e.merchantId ?? null,
    before: (e.before ?? null) as Json,
    after: (e.after ?? null) as Json,
    reason: e.reason ?? null,
  });
  if (error) throw new Error(`audit insert failed: ${error.message}`);
}
