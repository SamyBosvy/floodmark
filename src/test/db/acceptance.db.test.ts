// @vitest-environment node
/**
 * Database acceptance tests. They apply the project's real migrations to a throwaway local
 * Postgres (with a small stand-in for the auth schema) and then act as each database role,
 * the way someone calling the database directly would. Skipped when no local Postgres can start.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = "drizzle/migrations";
const DEMO = "00000000-0000-4000-8000-0000000000d0";
const LIVE = "00000000-0000-4000-8000-0000000000a1";
const M_DEMO = "11111111-0000-4000-8000-000000000001";
const M_LIVE = "11111111-0000-4000-8000-000000000002";
const M_SOLE = "11111111-0000-4000-8000-000000000003";
const DEC = "22222222-0000-4000-8000-000000000001";

let psql: string[] | null = null;
try {
  if (existsSync(MIGRATIONS) && spawnSync("nix", ["--version"]).status === 0) {
    const out = execFileSync("bash", ["scripts/local-db.sh", MIGRATIONS], { encoding: "utf8", env: { ...process.env, FLOODMARK_PGDIR: "/tmp/floodmark-pg-test", FLOODMARK_PGPORT: "54331" }, stdio: ["ignore", "pipe", "pipe"] });
    psql = (out.trim().split("\n").pop() ?? "").split(" ");
  }
} catch {
  psql = null;
}

interface Run {
  ok: boolean;
  out: string;
  err: string;
}
function sql(statement: string, as?: { role: "anon" | "authenticated" | "service_role"; sub?: string }): Run {
  if (!psql) throw new Error("no database");
  const prefix = as ? `set role ${as.role}; ${as.sub ? `set request.jwt.claim.sub = '${as.sub}';` : ""}` : "";
  const [bin, ...args] = psql;
  const r = spawnSync(bin as string, [...args, "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1", "-c", `${prefix} ${statement}`], { encoding: "utf8" });
  return { ok: r.status === 0, out: r.stdout.trim().split("\n").pop() ?? "", err: r.stderr };
}
const one = (statement: string) => sql(statement).out;

describe.skipIf(!psql)("database acceptance tests (local Postgres, real migrations)", () => {
  let maker = "";
  let checker = "";
  let noRole = "";

  beforeAll(() => {
    expect(sql(`insert into workspaces (id, name, is_demo, anchor_date) values ('${DEMO}', 'Demo', true, current_date), ('${LIVE}', 'Live', false, current_date)`).ok).toBe(true);
    expect(
      sql(`insert into merchants (id, workspace_id, name, legal_form, sector, mcc, country, onboarded_on, kyc_tier, health_score) values
        ('${M_DEMO}', '${DEMO}', 'Demo Merchant', 'company', 'travel', '4722', 'IE', current_date - 100, 'High', 80),
        ('${M_LIVE}', '${LIVE}', 'Live Merchant', 'company', 'travel', '4722', 'IE', current_date - 100, 'High', 80),
        ('${M_SOLE}', '${LIVE}', 'Live Sole Trader', 'sole_trader', 'furniture', '5712', 'FR', current_date - 100, 'Low', 70)`).ok,
    ).toBe(true);
    expect(sql(`insert into allowed_emails (email, role) values ('maker@example.test', 'risk_analyst'), ('checker@example.test', 'risk_lead'), ('boss@example.test', 'owner'), ('gone@example.test', 'viewer')`).ok).toBe(true);
    expect(sql(`update allowed_emails set revoked_at = now() where email = 'gone@example.test'`).ok).toBe(true);
    maker = one(`insert into auth.users (email) values ('maker@example.test') returning id`);
    checker = one(`insert into auth.users (email) values ('checker@example.test') returning id`);
    noRole = one(`insert into auth.users (email) values ('boss@example.test') returning id`);
    expect(maker).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      sql(`insert into decisions (id, workspace_id, merchant_id, ref, kind, proposal, snapshot_date, reason, maker_id, maker_name, status)
        values ('${DEC}', '${LIVE}', '${M_LIVE}', 'DEC-0001', 'reserve', '{"type":"fixed","amount":1000}', current_date, 'Exposure is above the reserve.', '${maker}', 'Maker', 'Submitted')`, { role: "service_role" }).ok,
    ).toBe(true);
    expect(sql(`insert into audit_events (workspace_id, actor_name, actor_role, action, entity) values ('${LIVE}', 'Maker', 'risk_analyst', 'decision.submitted', 'decision'), ('${DEMO}', 'Demo', 'risk_analyst', 'decision.submitted', 'decision')`, { role: "service_role" }).ok).toBe(true);
  }, 180_000);

  afterAll(() => {
    spawnSync("bash", ["-c", "nix shell nixpkgs#postgresql_16 -c pg_ctl -D /tmp/floodmark-pg-test/data stop -m immediate"], { stdio: "ignore" });
  });

  describe("Acceptance 3: a user cannot approve their own proposal, even by calling the database directly", () => {
    it("the maker, signed in, cannot update the decision at all", () => {
      const r = sql(`update decisions set status = 'Approved', checker_id = '${maker}', checker_name = 'Maker', review_reason = 'Looks fine to me.' where id = '${DEC}'`, { role: "authenticated", sub: maker });
      expect(r.ok).toBe(false);
      expect(r.err).toMatch(/permission denied/);
      expect(one(`select status from decisions where id = '${DEC}'`)).toBe("Submitted");
    });
    it("a signed-in user cannot insert an already approved decision", () => {
      const r = sql(`insert into decisions (workspace_id, merchant_id, ref, kind, proposal, snapshot_date, maker_id, maker_name, checker_id, checker_name, review_reason, status) values ('${LIVE}', '${M_LIVE}', 'DEC-0099', 'reserve', '{}', current_date, '${maker}', 'Maker', '${checker}', 'Checker', 'ok then', 'Approved')`, { role: "authenticated", sub: maker });
      expect(r.ok).toBe(false);
    });
    it("even the server's own role is refused when maker and checker are the same person", () => {
      const r = sql(`update decisions set status = 'Approved', checker_id = '${maker}', checker_name = 'Maker', review_reason = 'Looks fine to me.' where id = '${DEC}'`, { role: "service_role" });
      expect(r.ok).toBe(false);
      expect(r.err).toMatch(/same_person/);
    });
    it("returning or rejecting your own proposal is refused too", () => {
      for (const status of ["Returned", "Rejected"]) {
        const r = sql(`update decisions set status = '${status}', checker_id = '${maker}', review_reason = 'No.' where id = '${DEC}'`, { role: "service_role" });
        expect(r.err).toMatch(/same_person/);
      }
    });
    it("a review without a reason is refused", () => {
      const r = sql(`update decisions set status = 'Approved', checker_id = '${checker}', checker_name = 'Checker' where id = '${DEC}'`, { role: "service_role" });
      expect(r.err).toMatch(/review_reason_missing/);
    });
    it("a different checker with a reason can approve, and the decision is then final", () => {
      expect(sql(`update decisions set status = 'Approved', checker_id = '${checker}', checker_name = 'Checker', review_reason = 'Figures checked.' where id = '${DEC}'`, { role: "service_role" }).ok).toBe(true);
      expect(sql(`update decisions set status = 'Draft' where id = '${DEC}'`, { role: "service_role" }).err).toMatch(/decided/);
    });
    it("a proposal on an 11-day-old snapshot cannot be submitted or approved", () => {
      const base = `insert into decisions (workspace_id, merchant_id, ref, kind, proposal, snapshot_date, reason, maker_id, maker_name, status) values ('${LIVE}', '${M_LIVE}', `;
      expect(sql(`${base} 'DEC-0002', 'reserve', '{}', current_date - 11, 'Raise the reserve to target.', '${maker}', 'Maker', 'Submitted')`, { role: "service_role" }).err).toMatch(/stale_snapshot/);
      expect(sql(`${base} 'DEC-0003', 'reserve', '{}', current_date - 7, 'Raise the reserve to target.', '${maker}', 'Maker', 'Submitted')`, { role: "service_role" }).ok).toBe(true);
      expect(sql(`${base} 'DEC-0004', 'reserve', '{}', current_date - 11, null, '${maker}', 'Maker', 'Draft')`, { role: "service_role" }).ok).toBe(true);
    });
    it("a decision about a sole trader needs a written reason", () => {
      const r = sql(`insert into decisions (workspace_id, merchant_id, ref, kind, proposal, snapshot_date, reason, maker_id, maker_name, status) values ('${LIVE}', '${M_SOLE}', 'DEC-0005', 'reserve', '{}', current_date, null, '${maker}', 'Maker', 'Submitted')`, { role: "service_role" });
      expect(r.err).toMatch(/sole_trader_no_reason/);
    });
  });

  describe("Acceptance 4: a signed-out visitor cannot write any row or read any row outside the demo workspace", () => {
    const anon = { role: "anon" as const };
    const tables = ["merchants", "daily_totals", "disputes", "evidence", "reserves", "score_results", "ai_drafts", "decisions", "audit_events", "settings"];
    it("reads only demo rows from every data table and view", () => {
      for (const t of [...tables, "v_merchants", "v_daily_totals", "v_disputes", "v_evidence", "v_score_results", "v_ai_drafts", "v_decisions", "v_audit_events", "v_settings"]) {
        const r = sql(`select count(*) filter (where workspace_id <> '${DEMO}') from ${t}`, anon);
        expect(r.ok, t).toBe(true);
        expect(r.out, t).toBe("0");
      }
      expect(sql(`select count(*) from merchants`, anon).out).toBe("1");
      expect(sql(`select count(*) from workspaces`, anon).out).toBe("1");
      expect(sql(`select count(*) from merchant_metrics('${LIVE}')`, anon).out).toBe("0");
      expect(sql(`select count(*) from merchant_metrics('${DEMO}')`, anon).out).toBe("1");
    });
    it("cannot read access tables", () => {
      for (const t of ["allowed_emails", "user_roles", "profiles"]) expect(sql(`select count(*) from ${t}`, anon).err, t).toMatch(/permission denied/);
    });
    it("cannot insert, update or delete in any table, the demo workspace included", () => {
      for (const t of [...tables, "workspaces", "allowed_emails", "user_roles", "profiles"]) {
        expect(sql(`delete from ${t}`, anon).err, `delete ${t}`).toMatch(/permission denied/);
        expect(sql(`update ${t} set ${t === "allowed_emails" ? "email" : t === "user_roles" ? "role" : t === "settings" ? "key" : t === "profiles" ? "display_name" : t === "workspaces" ? "name" : "workspace_id"} = default`, anon).err, `update ${t}`).toMatch(/permission denied/);
      }
      expect(sql(`insert into merchants (id, workspace_id, name, legal_form, sector, mcc, country, onboarded_on, kyc_tier, health_score) values (gen_random_uuid(), '${DEMO}', 'X', 'company', 'travel', '1', 'IE', current_date, 'Low', 1)`, anon).err).toMatch(/permission denied/);
      expect(sql(`insert into audit_events (workspace_id, actor_name, actor_role, action, entity) values ('${DEMO}', 'x', 'x', 'x', 'x')`, anon).err).toMatch(/permission denied/);
      expect(sql(`insert into allowed_emails (email, role) values ('me@example.test', 'owner')`, anon).err).toMatch(/permission denied/);
    });
    it("a signed-in person with a role reads the demo and their workspace; one without a role reads only the demo", () => {
      expect(sql(`select count(*) from merchants`, { role: "authenticated", sub: maker }).out).toBe("3");
      expect(sql(`select count(*) from merchants`, { role: "authenticated", sub: noRole }).out).toBe("1");
      expect(sql(`select count(*) from allowed_emails`, { role: "authenticated", sub: maker }).out).toBe("0");
    });
  });

  describe("Acceptance 5: an email that is not on the allowlist cannot create an account", () => {
    it("is refused", () => {
      const r = sql(`insert into auth.users (email) values ('stranger@example.test')`);
      expect(r.ok).toBe(false);
      expect(r.err).toMatch(/not_invited/);
      expect(one(`select count(*) from auth.users where email = 'stranger@example.test'`)).toBe("0");
    });
    it("a revoked invitation is refused", () => {
      expect(sql(`insert into auth.users (email) values ('gone@example.test')`).err).toMatch(/not_invited/);
    });
    it("an invited email gets a profile and exactly the invited role", () => {
      expect(one(`select role from user_roles where user_id = '${maker}'`)).toBe("risk_analyst");
      expect(one(`select count(*) from profiles where id = '${maker}' and workspace_id = '${LIVE}'`)).toBe("1");
    });
    it("the allowlist never grants the owner role: only the server secret does", () => {
      expect(one(`select count(*) from user_roles where user_id = '${noRole}'`)).toBe("0");
    });
  });

  describe("Acceptance 6: no role can update or delete an audit event", () => {
    it.each([
      ["anon", { role: "anon" as const }],
      ["a signed-in analyst", { role: "authenticated" as const, sub: "MAKER" }],
      ["the server's own role", { role: "service_role" as const }],
      ["the database owner", undefined],
    ])("%s", (_name, as) => {
      const who = as && "sub" in as ? { ...as, sub: maker } : as;
      for (const statement of [`update audit_events set reason = 'edited'`, `delete from audit_events`, `truncate audit_events`]) {
        const r = sql(statement, who);
        expect(r.ok, statement).toBe(false);
        expect(r.err, statement).toMatch(/append-only|permission denied/);
      }
    });
    it("the events are all still there, unchanged", () => {
      expect(one(`select count(*) || ':' || count(reason) from audit_events`)).toBe("2:0");
    });
  });
  describe("atomic review", () => {
    const id = "33333333-0000-4000-8000-000000000001";
    it("a failed reserve effect rolls back both the decision and its audit entry", () => {
      expect(sql(`insert into decisions(id,workspace_id,merchant_id,ref,kind,proposal,snapshot_date,reason,maker_id,maker_name,status)
        values('${id}','${LIVE}','${M_LIVE}','DEC-0100','reserve','{"type":"fixed","amount":1000}',current_date,'Reserve needed.','${maker}','Maker','Submitted')`,{role:"service_role"}).ok).toBe(true);
      const before = one(`select count(*) from audit_events`);
      const r = sql(`select commit_review('${checker}','${LIVE}','${id}','Approved','Reviewed current data.')`,{role:"service_role"});
      expect(r.err).toMatch(/missing_effect/);
      expect(one(`select status from decisions where id='${id}'`)).toBe("Submitted");
      expect(one(`select count(*) from audit_events`)).toBe(before);
    });
    it("the signed-in checker cannot call the privileged transaction directly", () => {
      expect(sql(`select commit_review('${checker}','${LIVE}','${id}','Approved','Reviewed.')`,{role:"authenticated",sub:checker}).err).toMatch(/permission denied/);
    });
    it("a verified review applies the reserve and logs it exactly once", () => {
      const effect = '{"type":"fixed","percentage":0,"days_held":0,"balance":1000,"payout_delay_days":0,"monthly_sales_limit":null}';
      expect(sql(`select commit_review('${checker}','${LIVE}','${id}','Approved','Reviewed current data.','${effect}')`,{role:"service_role"}).ok).toBe(true);
      expect(one(`select status from decisions where id='${id}'`)).toBe("Approved");
      expect(one(`select balance from reserves where merchant_id='${M_LIVE}'`)).toBe("1000.00");
      expect(one(`select count(*) from audit_events where entity_id='DEC-0100' and action='decision.approved'`)).toBe("1");
      expect(sql(`select commit_review('${checker}','${LIVE}','${id}','Approved','Reviewed.','${effect}')`,{role:"service_role"}).err).toMatch(/invalid_status/);
    });
  });

  it("language is an owner-only editable profile field, not permission to edit membership", () => {
    expect(sql(`update profiles set locale='fr' where id='${maker}'`,{role:"authenticated",sub:maker}).ok).toBe(true);
    expect(one(`select locale from profiles where id='${maker}'`)).toBe("fr");
    expect(sql(`update profiles set locale='en' where id='${maker}'`,{role:"authenticated",sub:checker}).ok).toBe(true);
    expect(one(`select locale from profiles where id='${maker}'`)).toBe("fr");
    expect(sql(`update profiles set workspace_id='${DEMO}' where id='${maker}'`,{role:"authenticated",sub:maker}).err).toMatch(/permission denied/);
    expect(sql(`update profiles set locale='xx' where id='${maker}'`,{role:"authenticated",sub:maker}).err).toMatch(/invalid_locale/);
  });

});
