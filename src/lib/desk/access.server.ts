import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { audit, getActor, type Actor } from "./actor.server";
import { fail, ok, type Result } from "./result";
import type { AppRole, Db } from "./types";

type InvitableRole = Exclude<AppRole, "owner">;

function ownerEmail(): string | null {
  const v = process.env["OWNER_EMAIL"];
  return v ? v.trim().toLowerCase() : null;
}

/**
 * Called before sign-up. The only thing it does is make sure the owner's own address is on the
 * allowlist, so the owner can create the first account. It reveals nothing about any address.
 */
export async function prepareSignup(email: string): Promise<void> {
  const owner = ownerEmail();
  if (!owner || email.trim().toLowerCase() !== owner) return;
  const { error } = await supabaseAdmin.from("allowed_emails").upsert({ email: owner, role: "owner" }, { onConflict: "email", ignoreDuplicates: true });
  if (error) console.error("owner allowlist upsert failed", error.message);
}

export interface AccessState {
  role: AppRole | null;
  name: string;
  workspaceId: string | null;
  userId: string;
}

/** Runs after sign-in. Grants the owner role when, and only when, the confirmed email equals the OWNER_EMAIL secret. */
export async function syncAccess(ctx: { supabase: Db; userId: string }): Promise<AccessState> {
  const owner = ownerEmail();
  if (owner) {
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(ctx.userId);
    const email = user.user?.email?.toLowerCase();
    if (email === owner && user.user?.email_confirmed_at) {
      const { data: existing } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", ctx.userId).eq("role", "owner").maybeSingle();
      if (!existing) {
        const { error } = await supabaseAdmin.from("user_roles").insert({ user_id: ctx.userId, role: "owner" });
        if (!error) {
          const actor = await getActor(ctx);
          if (actor) await audit(actor, { action: "access.owner_granted", entity: "access", entityId: "owner", after: { role: "owner" }, reason: "Email matches the OWNER_EMAIL server secret." });
        }
      }
    }
  }
  const actor = await getActor(ctx);
  if (actor) return { role: actor.role, name: actor.name, workspaceId: actor.workspaceId, userId: ctx.userId };
  const { data: profile } = await ctx.supabase.from("profiles").select("display_name").eq("id", ctx.userId).maybeSingle();
  return { role: null, name: profile?.display_name ?? "", workspaceId: null, userId: ctx.userId };
}

export async function invite(actor: Actor, emailRaw: string, role: InvitableRole): Promise<Result<{ email: string }>> {
  if (actor.role !== "owner") return fail("forbidden");
  const email = emailRaw.trim().toLowerCase();
  if (email === ownerEmail()) return fail("duplicate");
  const { data: existing, error: readError } = await supabaseAdmin.from("allowed_emails").select("email").eq("email", email).maybeSingle();
  if (readError) return fail("failed", { detail: readError.message });
  if (existing) return fail("duplicate");
  const { error } = await supabaseAdmin.from("allowed_emails").insert({ email, role, invited_by: actor.id });
  if (error) return fail("failed", { detail: error.message });
  await audit(actor, { action: "access.invited", entity: "access", entityId: email, after: { role } });
  return ok({ email });
}

async function readEntry(email: string) {
  const { data, error } = await supabaseAdmin.from("allowed_emails").select("email, role, user_id, revoked_at").eq("email", email).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function changeRole(actor: Actor, email: string, role: InvitableRole): Promise<Result<null>> {
  if (actor.role !== "owner") return fail("forbidden");
  const entry = await readEntry(email);
  if (!entry || entry.role === "owner") return fail("not_found");
  const { error } = await supabaseAdmin.from("allowed_emails").update({ role }).eq("email", email);
  if (error) return fail("failed", { detail: error.message });
  if (entry.user_id && !entry.revoked_at) {
    const { error: delError } = await supabaseAdmin.from("user_roles").delete().eq("user_id", entry.user_id).neq("role", "owner");
    if (delError) return fail("failed", { detail: delError.message });
    const { error: insError } = await supabaseAdmin.from("user_roles").insert({ user_id: entry.user_id, role });
    if (insError) return fail("failed", { detail: insError.message });
  }
  await audit(actor, { action: "access.role_changed", entity: "access", entityId: email, before: { role: entry.role }, after: { role } });
  return ok(null);
}

export async function setRevoked(actor: Actor, email: string, revoked: boolean): Promise<Result<null>> {
  if (actor.role !== "owner") return fail("forbidden");
  const entry = await readEntry(email);
  if (!entry || entry.role === "owner") return fail("not_found");
  const { error } = await supabaseAdmin.from("allowed_emails").update({ revoked_at: revoked ? new Date().toISOString() : null }).eq("email", email);
  if (error) return fail("failed", { detail: error.message });
  if (entry.user_id) {
    const { error: delError } = await supabaseAdmin.from("user_roles").delete().eq("user_id", entry.user_id).neq("role", "owner");
    if (delError) return fail("failed", { detail: delError.message });
    if (!revoked) {
      const { error: insError } = await supabaseAdmin.from("user_roles").insert({ user_id: entry.user_id, role: entry.role });
      if (insError) return fail("failed", { detail: insError.message });
    }
  }
  await audit(actor, { action: revoked ? "access.revoked" : "access.role_changed", entity: "access", entityId: email, before: { revoked: !revoked }, after: { revoked, role: entry.role } });
  return ok(null);
}
