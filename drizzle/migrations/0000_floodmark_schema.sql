-- Floodmark schema: workspaces, access, risk data, append-only audit log.
-- Synthetic data only. Nothing here connects to a card scheme, bank or acquirer.

create type public.app_role as enum ('owner', 'risk_analyst', 'risk_lead', 'disputes_specialist', 'viewer');

-- ---------------------------------------------------------------------------
-- Workspaces. The demo workspace is readable by anyone; the live one by members.
-- anchor_date is the day the synthetic data was generated for. Rows marked "rel"
-- are stored relative to it and read through the v_* views, which move them to today.
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key,
  name text not null,
  is_demo boolean not null default false,
  anchor_date date not null
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  workspace_id uuid not null references public.workspaces(id),
  created_at timestamptz not null default now()
);
create index profiles_workspace_idx on public.profiles (workspace_id);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);

create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  role public.app_role not null,
  invite_token uuid not null default gen_random_uuid(),
  invited_by uuid,
  user_id uuid,
  created_at timestamptz not null default now(),
  registered_at timestamptz,
  revoked_at timestamptz
);
create index allowed_emails_user_idx on public.allowed_emails (user_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer, so policies never recurse).
-- ---------------------------------------------------------------------------
create function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create function public.is_member(_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.workspace_id = _workspace_id
      and exists (select 1 from public.user_roles r where r.user_id = p.id)
  )
$$;

-- Workspaces a signed-out visitor may read: the demo only.
create function public.demo_workspace_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.workspaces where is_demo
$$;

-- Workspaces the signed-in user may read: the demo, plus their own while they hold a role.
create function public.readable_workspace_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.workspaces where is_demo
  union
  select p.workspace_id from public.profiles p
  where p.id = auth.uid() and exists (select 1 from public.user_roles r where r.user_id = p.id)
$$;

revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated, service_role;
revoke execute on function public.demo_workspace_ids() from public;
grant execute on function public.demo_workspace_ids() to anon, authenticated, service_role;
revoke execute on function public.readable_workspace_ids() from public, anon;
grant execute on function public.readable_workspace_ids() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Risk data
-- ---------------------------------------------------------------------------
create table public.merchants (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id),
  rel boolean not null default false,
  name text not null,
  legal_form text not null check (legal_form in ('company', 'sole_trader')),
  sector text not null check (sector in ('restaurants','retail','travel','events','furniture','online_courses','subscriptions','electronics','trades')),
  mcc text not null,
  country text not null check (country in ('FR','BE','IE','NL','PL','PT')),
  onboarded_on date not null,
  kyc_tier text not null check (kyc_tier in ('Low','Medium','High')),
  health_score integer not null check (health_score between 0 and 100),
  status text not null default 'active' check (status in ('active','closed','failed')),
  failed_on date,
  negative_balance numeric(14,2) not null default 0,
  negative_days_90 integer not null default 0,
  story text
);
create index merchants_workspace_idx on public.merchants (workspace_id);

create table public.daily_totals (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  day date not null,
  channel text not null check (channel in ('card_reader','online','invoice')),
  payment_count integer not null,
  sales_eur numeric(14,2) not null,
  refunds_eur numeric(14,2) not null default 0,
  failed_payments integer not null default 0,
  share_delivered_later numeric(6,4) not null default 0,
  avg_days_to_delivery numeric(8,2) not null default 0,
  loaded_at timestamptz not null,
  unique (merchant_id, day, channel)
);
create index daily_totals_ws_day_idx on public.daily_totals (workspace_id, day);

create table public.disputes (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  rel boolean not null default false,
  ref text not null,
  network text not null check (network in ('visa','mastercard')),
  type text not null check (type in ('fraud_report','dispute')),
  reason text not null check (reason in ('fraud','not_received','not_as_described','cancelled_subscription','duplicate')),
  amount numeric(14,2) not null,
  payment_date date not null,
  opened_on date not null,
  reply_deadline date not null,
  status text not null default 'open' check (status in ('open','ready_to_send','sent','accepted','closed')),
  outcome text check (outcome in ('won','lost')),
  sent_at timestamptz,
  sent_by_name text,
  unique (workspace_id, ref)
);
create index disputes_merchant_idx on public.disputes (merchant_id);
create index disputes_ws_opened_idx on public.disputes (workspace_id, opened_on);

create table public.evidence (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  dispute_id uuid references public.disputes(id) on delete cascade,
  rel boolean not null default false,
  ref text not null,
  type text not null,
  dated_on date not null,
  text text not null,
  unique (workspace_id, ref)
);
create index evidence_merchant_idx on public.evidence (merchant_id);
create index evidence_dispute_idx on public.evidence (dispute_id);

create table public.reserves (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null unique references public.merchants(id) on delete cascade,
  type text not null check (type in ('rolling','fixed')),
  percentage numeric(6,4) not null default 0,
  days_held integer not null default 0,
  balance numeric(14,2) not null default 0,
  payout_delay_days integer not null default 0,
  monthly_sales_limit numeric(14,2),
  updated_at timestamptz not null default now()
);
create index reserves_workspace_idx on public.reserves (workspace_id);

create table public.score_results (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  rel boolean not null default false,
  scored_on date not null,
  points jsonb not null,
  total integer not null check (total between 0 and 160),
  band text not null check (band in ('A','B','C','D','E')),
  override_band text check (override_band in ('A','B','C','D','E')),
  override_reason text
);
create index score_results_merchant_idx on public.score_results (merchant_id, scored_on desc);
create index score_results_workspace_idx on public.score_results (workspace_id);

create table public.ai_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  dispute_id uuid references public.disputes(id) on delete cascade,
  rel boolean not null default false,
  kind text not null check (kind in ('decision_memo','merchant_notice','dispute_reply','score_explanation')),
  text text not null,
  edited_text text,
  cited_evidence_ids text[] not null default '{}',
  snapshot_date date not null,
  snapshot jsonb,
  status text not null default 'pending' check (status in ('pending','accepted','edited','rejected')),
  source text not null default 'ai' check (source in ('ai','template')),
  created_by uuid,
  created_by_name text not null,
  created_at timestamptz not null default now()
);
create index ai_drafts_merchant_idx on public.ai_drafts (merchant_id);
create index ai_drafts_dispute_idx on public.ai_drafts (dispute_id);
create index ai_drafts_workspace_idx on public.ai_drafts (workspace_id);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  dispute_id uuid references public.disputes(id) on delete set null,
  ai_draft_id uuid references public.ai_drafts(id) on delete set null,
  rel boolean not null default false,
  ref text not null,
  kind text not null check (kind in ('reserve','limit','payout_delay','dispute_reply','close_account','score_override')),
  proposal jsonb not null,
  evidence_ids text[] not null default '{}',
  snapshot_date date not null,
  snapshot jsonb,
  reason text,
  maker_id uuid not null,
  maker_name text not null,
  checker_id uuid,
  checker_name text,
  status text not null default 'Draft' check (status in ('Draft','Submitted','Approved','Returned','Rejected')),
  review_reason text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  unique (workspace_id, ref)
);
create index decisions_merchant_idx on public.decisions (merchant_id);
create index decisions_ws_status_idx on public.decisions (workspace_id, status);
create index decisions_dispute_idx on public.decisions (dispute_id);
create index decisions_draft_idx on public.decisions (ai_draft_id);

create table public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id),
  rel boolean not null default false,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  entity text not null,
  entity_id text,
  merchant_id uuid,
  before jsonb,
  after jsonb,
  reason text
);
create index audit_events_ws_at_idx on public.audit_events (workspace_id, at desc);
create index audit_events_merchant_idx on public.audit_events (merchant_id);

create table public.settings (
  workspace_id uuid not null references public.workspaces(id),
  key text not null,
  value numeric not null,
  unit text not null check (unit in ('pct','num','days','x')),
  kind text not null check (kind in ('scheme_rule','northwind_assumption')),
  source text not null,
  checked_on date not null,
  rel boolean not null default false,
  primary key (workspace_id, key)
);

-- ---------------------------------------------------------------------------
-- Grants: the browser may only read. Every write goes through a server function
-- that checks the caller's role and writes the audit event.
-- ---------------------------------------------------------------------------
grant select on public.workspaces, public.merchants, public.daily_totals, public.disputes, public.evidence,
  public.reserves, public.score_results, public.ai_drafts, public.decisions, public.audit_events, public.settings
  to anon, authenticated;
grant select on public.profiles, public.user_roles, public.allowed_emails to authenticated;
grant all on public.workspaces, public.profiles, public.user_roles, public.allowed_emails, public.merchants,
  public.daily_totals, public.disputes, public.evidence, public.reserves, public.score_results, public.ai_drafts,
  public.decisions, public.settings to service_role;
grant select, insert on public.audit_events to service_role;
grant usage on all sequences in schema public to service_role;

alter table public.workspaces enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.allowed_emails enable row level security;
alter table public.merchants enable row level security;
alter table public.daily_totals enable row level security;
alter table public.disputes enable row level security;
alter table public.evidence enable row level security;
alter table public.reserves enable row level security;
alter table public.score_results enable row level security;
alter table public.ai_drafts enable row level security;
alter table public.decisions enable row level security;
alter table public.audit_events enable row level security;
alter table public.settings enable row level security;

create policy "Visitors read the demo workspace" on public.workspaces for select to anon using (is_demo);
create policy "Users read the demo and their workspace" on public.workspaces for select to authenticated
  using (id in (select public.readable_workspace_ids()));

create policy "Members read colleagues" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_member(workspace_id)));
create policy "Users read their own roles, the owner reads all" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'owner')));
create policy "Owner reads the allowlist" on public.allowed_emails for select to authenticated
  using ((select public.has_role((select auth.uid()), 'owner')));

do $$
declare t text;
begin
  foreach t in array array['merchants','daily_totals','disputes','evidence','reserves','score_results','ai_drafts','decisions','audit_events','settings']
  loop
    execute format('create policy "Visitors read demo rows" on public.%I for select to anon using (workspace_id in (select public.demo_workspace_ids()))', t);
    execute format('create policy "Users read demo rows and their workspace rows" on public.%I for select to authenticated using (workspace_id in (select public.readable_workspace_ids()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Audit log: inserts only. No role may update, delete or truncate, the service role included.
-- ---------------------------------------------------------------------------
create function public.audit_events_append_only() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'audit_events is append-only: % is not allowed', tg_op using errcode = '42501';
end $$;
create trigger audit_events_no_update_delete before update or delete on public.audit_events
  for each row execute function public.audit_events_append_only();
create trigger audit_events_no_truncate before truncate on public.audit_events
  for each statement execute function public.audit_events_append_only();
revoke update, delete, truncate on public.audit_events from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4-eyes and the other hard blocks, enforced in the database as a last line of defence.
-- The server functions run the same rules first (src/lib/risk) and explain them in plain words.
-- ---------------------------------------------------------------------------
create function public.decisions_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_max_age integer;
  v_legal text;
  v_changed boolean := tg_op = 'INSERT' or new.status is distinct from old.status;
begin
  if tg_op = 'UPDATE' and old.status in ('Approved', 'Rejected') and v_changed then
    raise exception 'decided: an approved or rejected decision cannot change status' using errcode = '23514';
  end if;
  if new.status in ('Approved', 'Returned', 'Rejected') then
    if new.checker_id is null or new.checker_id = new.maker_id then
      raise exception 'same_person: maker and checker must be two different people' using errcode = '23514';
    end if;
    if coalesce(length(btrim(new.review_reason)), 0) < 3 then
      raise exception 'review_reason_missing: the checker must give a reason' using errcode = '23514';
    end if;
  end if;
  if v_changed and new.status in ('Submitted', 'Approved') then
    select legal_form into v_legal from public.merchants where id = new.merchant_id;
    if v_legal = 'sole_trader' and coalesce(length(btrim(new.reason)), 0) < 10 then
      raise exception 'sole_trader_no_reason: a decision about a sole trader needs a reason written by a person' using errcode = '23514';
    end if;
    if not new.rel then
      select value::integer into v_max_age from public.settings
        where workspace_id = new.workspace_id and key = 'snapshot_max_age_days';
      if current_date - new.snapshot_date > coalesce(v_max_age, 7) then
        raise exception 'stale_snapshot: the data snapshot is % days old', current_date - new.snapshot_date using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger decisions_guard before insert or update on public.decisions
  for each row execute function public.decisions_guard();
revoke execute on function public.decisions_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invite-only sign-up: an account is created only for an email on the allowlist.
-- The owner role is never granted here; the server grants it from the OWNER_EMAIL secret.
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row public.allowed_emails;
begin
  select * into v_row from public.allowed_emails where email = lower(new.email) and revoked_at is null;
  if not found then
    raise exception 'not_invited: this email address has not been invited' using errcode = '42501';
  end if;
  insert into public.profiles (id, display_name, workspace_id)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)),
    (select id from public.workspaces where not is_demo order by anchor_date limit 1)
  );
  if v_row.role <> 'owner' then
    insert into public.user_roles (user_id, role) values (new.id, v_row.role);
  end if;
  update public.allowed_emails set user_id = new.id, registered_at = now() where email = v_row.email;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Views that move relative rows to today. security_invoker keeps row-level security in force.
-- ---------------------------------------------------------------------------
create view public.v_merchants with (security_invoker = true) as
  select m.id, m.workspace_id, m.name, m.legal_form, m.sector, m.mcc, m.country,
    m.onboarded_on + case when m.rel then current_date - w.anchor_date else 0 end as onboarded_on,
    m.kyc_tier, m.health_score, m.status,
    m.failed_on + case when m.rel then current_date - w.anchor_date else 0 end as failed_on,
    m.negative_balance, m.negative_days_90, m.story
  from public.merchants m join public.workspaces w on w.id = m.workspace_id;

create view public.v_daily_totals with (security_invoker = true) as
  select t.id, t.workspace_id, t.merchant_id, t.day + (current_date - w.anchor_date) as day, t.channel,
    t.payment_count, t.sales_eur, t.refunds_eur, t.failed_payments, t.share_delivered_later, t.avg_days_to_delivery,
    t.loaded_at + make_interval(days => current_date - w.anchor_date) as loaded_at
  from public.daily_totals t join public.workspaces w on w.id = t.workspace_id;

create view public.v_disputes with (security_invoker = true) as
  select d.id, d.workspace_id, d.merchant_id, d.ref, d.network, d.type, d.reason, d.amount,
    d.payment_date + case when d.rel then current_date - w.anchor_date else 0 end as payment_date,
    d.opened_on + case when d.rel then current_date - w.anchor_date else 0 end as opened_on,
    d.reply_deadline + case when d.rel then current_date - w.anchor_date else 0 end as reply_deadline,
    d.status, d.outcome, d.sent_at, d.sent_by_name
  from public.disputes d join public.workspaces w on w.id = d.workspace_id;

create view public.v_evidence with (security_invoker = true) as
  select e.id, e.workspace_id, e.merchant_id, e.dispute_id, e.ref, e.type,
    e.dated_on + case when e.rel then current_date - w.anchor_date else 0 end as dated_on, e.text
  from public.evidence e join public.workspaces w on w.id = e.workspace_id;

create view public.v_score_results with (security_invoker = true) as
  select s.id, s.workspace_id, s.merchant_id,
    s.scored_on + case when s.rel then current_date - w.anchor_date else 0 end as scored_on,
    s.points, s.total, s.band, s.override_band, s.override_reason
  from public.score_results s join public.workspaces w on w.id = s.workspace_id;

create view public.v_ai_drafts with (security_invoker = true) as
  select a.id, a.workspace_id, a.merchant_id, a.dispute_id, a.kind, a.text, a.edited_text, a.cited_evidence_ids,
    a.snapshot_date + case when a.rel then current_date - w.anchor_date else 0 end as snapshot_date,
    a.snapshot, a.status, a.source, a.created_by, a.created_by_name,
    a.created_at + case when a.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as created_at
  from public.ai_drafts a join public.workspaces w on w.id = a.workspace_id;

create view public.v_decisions with (security_invoker = true) as
  select d.id, d.workspace_id, d.merchant_id, d.dispute_id, d.ai_draft_id, d.rel, d.ref, d.kind, d.proposal, d.evidence_ids,
    d.snapshot_date + case when d.rel then current_date - w.anchor_date else 0 end as snapshot_date,
    d.snapshot, d.reason, d.maker_id, d.maker_name, d.checker_id, d.checker_name, d.status, d.review_reason,
    d.created_at + case when d.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as created_at,
    d.submitted_at + case when d.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as submitted_at,
    d.decided_at + case when d.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as decided_at
  from public.decisions d join public.workspaces w on w.id = d.workspace_id;

create view public.v_audit_events with (security_invoker = true) as
  select a.id, a.workspace_id,
    a.at + case when a.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as at,
    a.actor_id, a.actor_name, a.actor_role, a.action, a.entity, a.entity_id, a.merchant_id, a.before, a.after, a.reason
  from public.audit_events a join public.workspaces w on w.id = a.workspace_id;

create view public.v_settings with (security_invoker = true) as
  select s.workspace_id, s.key, s.value, s.unit, s.kind, s.source,
    s.checked_on + case when s.rel then current_date - w.anchor_date else 0 end as checked_on
  from public.settings s join public.workspaces w on w.id = s.workspace_id;

grant select on public.v_merchants, public.v_daily_totals, public.v_disputes, public.v_evidence, public.v_score_results,
  public.v_ai_drafts, public.v_decisions, public.v_audit_events, public.v_settings to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- One row of raw inputs per merchant. Formulas are NOT applied here: the app's risk module does that.
-- Daily totals and disputes are aggregated separately before they are joined, so nothing is counted twice.
-- ---------------------------------------------------------------------------
create function public.merchant_metrics(p_ws uuid)
returns table (
  merchant_id uuid,
  online_sales_30 numeric, online_count_30 numeric, share_later numeric, days_to_delivery numeric,
  card_sales_90 numeric, card_sales_30 numeric, card_refunds_30 numeric, sales_30 numeric, refunds_30 numeric,
  sales_14 numeric, sales_prior_30 numeric, online_count_prior_60 numeric,
  online_count_mtd numeric, online_sales_mtd numeric, card_count_last_month numeric, online_count_12m numeric,
  failed_peak numeric, failed_peak_day date, failed_avg_30 numeric,
  dispute_value_90 numeric, disputes_won numeric, disputes_lost numeric, disputes_30 numeric, disputes_prior_60 numeric,
  visa_fraud_mtd numeric, visa_disputes_mtd numeric, mc_chargebacks_mtd numeric, fraud_value_mtd numeric,
  disputes_12m numeric, open_disputes numeric, last_day date, last_loaded_at timestamptz
)
language sql stable security invoker set search_path = public as $$
  with p as (
    select current_date as today,
      date_trunc('month', current_date - 1)::date as m0,
      (date_trunc('month', current_date - 1) - interval '1 month')::date as m1
  ),
  dt as (
    select t.* from public.v_daily_totals t where t.workspace_id = p_ws and t.day >= current_date - 366 and t.day < current_date
  ),
  totals as (
    select dt.merchant_id,
      coalesce(sum(sales_eur) filter (where channel = 'online' and day >= today - 30), 0) as online_sales_30,
      coalesce(sum(payment_count) filter (where channel = 'online' and day >= today - 30), 0) as online_count_30,
      coalesce(sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= today - 30)
        / nullif(sum(sales_eur) filter (where channel = 'online' and day >= today - 30), 0), 0) as share_later,
      coalesce(sum(sales_eur * share_delivered_later * avg_days_to_delivery) filter (where channel = 'online' and day >= today - 30)
        / nullif(sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= today - 30), 0), 0) as days_to_delivery,
      coalesce(sum(sales_eur) filter (where channel <> 'invoice' and day >= today - 90), 0) as card_sales_90,
      coalesce(sum(sales_eur) filter (where channel <> 'invoice' and day >= today - 30), 0) as card_sales_30,
      coalesce(sum(refunds_eur) filter (where channel <> 'invoice' and day >= today - 30), 0) as card_refunds_30,
      coalesce(sum(sales_eur) filter (where day >= today - 30), 0) as sales_30,
      coalesce(sum(refunds_eur) filter (where day >= today - 30), 0) as refunds_30,
      coalesce(sum(sales_eur) filter (where day >= today - 14), 0) as sales_14,
      coalesce(sum(sales_eur) filter (where day >= today - 44 and day < today - 14), 0) as sales_prior_30,
      coalesce(sum(payment_count) filter (where channel = 'online' and day >= today - 90 and day < today - 30), 0) as online_count_prior_60,
      coalesce(sum(payment_count) filter (where channel = 'online' and day >= m0), 0) as online_count_mtd,
      coalesce(sum(sales_eur) filter (where channel = 'online' and day >= m0), 0) as online_sales_mtd,
      coalesce(sum(payment_count) filter (where channel <> 'invoice' and day >= m1 and day < m0), 0) as card_count_last_month,
      coalesce(sum(payment_count) filter (where channel = 'online'), 0) as online_count_12m,
      max(day) as last_day, max(loaded_at) as last_loaded_at
    from dt cross join p group by dt.merchant_id
  ),
  failed_by_day as (
    select dt.merchant_id, dt.day, sum(dt.failed_payments) as failed
    from dt cross join p where dt.day >= today - 33 group by dt.merchant_id, dt.day
  ),
  failed as (
    select f.merchant_id,
      max(f.failed) filter (where f.day >= today - 3) as failed_peak,
      (array_agg(f.day order by f.failed desc) filter (where f.day >= today - 3))[1] as failed_peak_day,
      avg(f.failed) filter (where f.day < today - 3) as failed_avg_30
    from failed_by_day f cross join p group by f.merchant_id
  ),
  disp as (
    select d.merchant_id,
      coalesce(sum(d.amount) filter (where d.opened_on >= today - 90), 0) as dispute_value_90,
      count(*) filter (where d.outcome = 'won' and d.opened_on >= today - 365) as disputes_won,
      count(*) filter (where d.outcome = 'lost' and d.opened_on >= today - 365) as disputes_lost,
      count(*) filter (where d.opened_on >= today - 30) as disputes_30,
      count(*) filter (where d.opened_on >= today - 90 and d.opened_on < today - 30) as disputes_prior_60,
      count(*) filter (where d.network = 'visa' and d.type = 'fraud_report' and d.opened_on >= m0) as visa_fraud_mtd,
      count(*) filter (where d.network = 'visa' and d.type = 'dispute' and d.opened_on >= m0) as visa_disputes_mtd,
      count(*) filter (where d.network = 'mastercard' and d.type = 'dispute' and d.opened_on >= m0) as mc_chargebacks_mtd,
      coalesce(sum(d.amount) filter (where d.type = 'fraud_report' and d.opened_on >= m0), 0) as fraud_value_mtd,
      count(*) filter (where d.opened_on >= today - 365) as disputes_12m,
      count(*) filter (where d.status in ('open', 'ready_to_send')) as open_disputes
    from public.v_disputes d cross join p where d.workspace_id = p_ws group by d.merchant_id
  )
  select m.id,
    coalesce(t.online_sales_30, 0), coalesce(t.online_count_30, 0), coalesce(t.share_later, 0), coalesce(t.days_to_delivery, 0),
    coalesce(t.card_sales_90, 0), coalesce(t.card_sales_30, 0), coalesce(t.card_refunds_30, 0), coalesce(t.sales_30, 0), coalesce(t.refunds_30, 0),
    coalesce(t.sales_14, 0), coalesce(t.sales_prior_30, 0), coalesce(t.online_count_prior_60, 0),
    coalesce(t.online_count_mtd, 0), coalesce(t.online_sales_mtd, 0), coalesce(t.card_count_last_month, 0), coalesce(t.online_count_12m, 0),
    coalesce(f.failed_peak, 0), f.failed_peak_day, coalesce(f.failed_avg_30, 0),
    coalesce(d.dispute_value_90, 0), coalesce(d.disputes_won, 0)::numeric, coalesce(d.disputes_lost, 0)::numeric,
    coalesce(d.disputes_30, 0)::numeric, coalesce(d.disputes_prior_60, 0)::numeric,
    coalesce(d.visa_fraud_mtd, 0)::numeric, coalesce(d.visa_disputes_mtd, 0)::numeric, coalesce(d.mc_chargebacks_mtd, 0)::numeric,
    coalesce(d.fraud_value_mtd, 0), coalesce(d.disputes_12m, 0)::numeric, coalesce(d.open_disputes, 0)::numeric,
    t.last_day, t.last_loaded_at
  from public.merchants m
  left join totals t on t.merchant_id = m.id
  left join failed f on f.merchant_id = m.id
  left join disp d on d.merchant_id = m.id
  where m.workspace_id = p_ws
$$;
grant execute on function public.merchant_metrics(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- SQL library: five saved read-only queries (text kept in src/lib/desk/sql-library.ts).
-- ---------------------------------------------------------------------------
create function public.q_dispute_ratio_by_month(p_ws uuid) returns table (merchant text, month date, online_payments numeric, disputes numeric, ratio numeric)
language sql stable security invoker set search_path = public as $q$
with payments as (
  select merchant_id, date_trunc('month', day)::date as month, sum(payment_count) as online_payments
  from v_daily_totals
  where workspace_id = p_ws and channel = 'online' and day >= current_date - 365
  group by merchant_id, date_trunc('month', day)
),
dispute_counts as (
  select merchant_id, date_trunc('month', opened_on)::date as month, count(*) as disputes
  from v_disputes
  where workspace_id = p_ws and opened_on >= current_date - 365
  group by merchant_id, date_trunc('month', opened_on)
)
select m.name as merchant, p.month, p.online_payments, coalesce(d.disputes, 0)::numeric as disputes,
  round(coalesce(d.disputes, 0)::numeric / nullif(p.online_payments, 0), 4) as ratio
from payments p
join v_merchants m on m.id = p.merchant_id
left join dispute_counts d on d.merchant_id = p.merchant_id and d.month = p.month
where coalesce(d.disputes, 0) > 0
order by p.month desc, ratio desc nulls last
limit 60
$q$;
grant execute on function public.q_dispute_ratio_by_month(uuid) to anon, authenticated, service_role;

create function public.q_largest_uncovered(p_ws uuid) returns table (merchant text, exposure_eur numeric, reserve_eur numeric, uncovered_eur numeric)
language sql stable security invoker set search_path = public as $q$
with sales as (
  select merchant_id,
    sum(sales_eur) filter (where channel = 'online' and day >= current_date - 30) / 30 as avg_daily_online,
    sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= current_date - 30)
      / nullif(sum(sales_eur) filter (where channel = 'online' and day >= current_date - 30), 0) as share_later,
    sum(sales_eur * share_delivered_later * avg_days_to_delivery) filter (where channel = 'online' and day >= current_date - 30)
      / nullif(sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= current_date - 30), 0) as days_to_delivery,
    sum(refunds_eur) filter (where day >= current_date - 30) as refunds_30
  from v_daily_totals
  where workspace_id = p_ws and day >= current_date - 90 and day < current_date
  group by merchant_id
),
disp as (
  select merchant_id,
    sum(amount) filter (where opened_on >= current_date - 90) as dispute_value_90,
    count(*) filter (where outcome = 'won') as won,
    count(*) filter (where outcome = 'lost') as lost
  from v_disputes
  where workspace_id = p_ws and opened_on >= current_date - 365
  group by merchant_id
),
portfolio as (
  select sum(won)::numeric / nullif(sum(won) + sum(lost), 0) as win_rate from disp
),
exposure as (
  select m.name,
    coalesce(s.avg_daily_online * s.share_later * s.days_to_delivery, 0)
      + coalesce(d.dispute_value_90, 0) * (1 - coalesce(d.won::numeric / nullif(d.won + d.lost, 0), p.win_rate, 0))
      + coalesce(s.refunds_30, 0)
      + m.negative_balance as ead,
    coalesce(r.balance, 0) as reserve
  from v_merchants m
  cross join portfolio p
  left join sales s on s.merchant_id = m.id
  left join disp d on d.merchant_id = m.id
  left join reserves r on r.merchant_id = m.id
  where m.workspace_id = p_ws and m.status = 'active'
)
select name as merchant, round(ead) as exposure_eur, round(reserve) as reserve_eur,
  round(greatest(0, ead - reserve)) as uncovered_eur
from exposure
order by uncovered_eur desc
limit 10
$q$;
grant execute on function public.q_largest_uncovered(uuid) to anon, authenticated, service_role;

create function public.q_win_rate_by_reason(p_ws uuid) returns table (reason text, won numeric, lost numeric, win_rate numeric)
language sql stable security invoker set search_path = public as $q$
select reason,
  count(*) filter (where outcome = 'won')::numeric as won,
  count(*) filter (where outcome = 'lost')::numeric as lost,
  round(count(*) filter (where outcome = 'won')::numeric / nullif(count(*) filter (where outcome in ('won', 'lost')), 0), 4) as win_rate
from v_disputes
where workspace_id = p_ws and type = 'dispute'
group by reason
order by win_rate desc nulls last
$q$;
grant execute on function public.q_win_rate_by_reason(uuid) to anon, authenticated, service_role;

create function public.q_maker_equals_checker(p_ws uuid) returns table (decision text, status text, maker text, checker text)
language sql stable security invoker set search_path = public as $q$
select ref as decision, status, maker_name as maker, checker_name as checker
from v_decisions
where workspace_id = p_ws and checker_id is not null and maker_id = checker_id
order by ref
$q$;
grant execute on function public.q_maker_equals_checker(uuid) to anon, authenticated, service_role;

create function public.q_band_vs_failed(p_ws uuid) returns table (band text, merchants numeric, failed numeric, failed_share numeric)
language sql stable security invoker set search_path = public as $q$
with last_score as (
  select distinct on (s.merchant_id) s.merchant_id, coalesce(s.override_band, s.band) as band
  from v_score_results s
  join v_merchants m on m.id = s.merchant_id
  where s.workspace_id = p_ws and (m.failed_on is null or s.scored_on < m.failed_on)
  order by s.merchant_id, s.scored_on desc
)
select l.band,
  count(*)::numeric as merchants,
  count(*) filter (where m.status = 'failed')::numeric as failed,
  round(count(*) filter (where m.status = 'failed')::numeric / count(*), 4) as failed_share
from last_score l
join v_merchants m on m.id = l.merchant_id
group by l.band
order by l.band
$q$;
grant execute on function public.q_band_vs_failed(uuid) to anon, authenticated, service_role;

