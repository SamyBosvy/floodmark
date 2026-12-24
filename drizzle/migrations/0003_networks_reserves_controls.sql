-- 6: payments by card network. 9: reserves that build up over time. 13: thresholds need a second person.
-- 14 and 15: expected chargebacks. 17: every action and its audit entry commit together, or not at all.

-- ---------------------------------------------------------------------------
-- Payments by network. Card payments are Visa or Mastercard; bank invoices are neither.
-- ---------------------------------------------------------------------------
alter table public.daily_totals add column if not exists visa_payments integer not null default 0;
create or replace view public.v_daily_totals with (security_invoker = true) as
  select t.id, t.workspace_id, t.merchant_id, t.day + (current_date - w.anchor_date) as day, t.channel,
    t.payment_count, t.sales_eur, t.refunds_eur, t.failed_payments, t.share_delivered_later, t.avg_days_to_delivery,
    t.loaded_at + make_interval(days => current_date - w.anchor_date) as loaded_at, t.visa_payments
  from public.daily_totals t join public.workspaces w on w.id = t.workspace_id;

-- ---------------------------------------------------------------------------
-- A reserve moves in a straight line from the balance on approval day to its target.
-- ---------------------------------------------------------------------------
alter table public.reserves add column if not exists target_balance numeric(14,2);
alter table public.reserves add column if not exists build_days integer not null default 0;
alter table public.reserves add column if not exists building_since date;
create or replace view public.v_reserves with (security_invoker = true) as
  select id, workspace_id, merchant_id, type, percentage, days_held,
    case when target_balance is null then balance
      when build_days <= 0 or building_since is null then target_balance
      else round(balance + (target_balance - balance) * least(1, greatest(0, current_date - building_since)::numeric / build_days), 2) end as balance,
    payout_delay_days, monthly_sales_limit, updated_at, target_balance,
    case when target_balance is not null and build_days > 0 and building_since + build_days > current_date then building_since + build_days end as full_on
  from public.reserves;
grant select on public.v_reserves to anon, authenticated, service_role;

drop function if exists public.merchant_metrics(uuid);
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
  disputes_12m numeric, open_disputes numeric, visa_online_mtd numeric, mc_payments_last_month numeric, last_day date, last_loaded_at timestamptz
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
      coalesce(sum(visa_payments) filter (where channel = 'online' and day >= m0), 0) as visa_online_mtd,
      coalesce(sum(payment_count - visa_payments) filter (where channel <> 'invoice' and day >= m1 and day < m0), 0) as mc_payments_last_month,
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
      -- Fraud reports are notices, not chargebacks: they never cost money by themselves.
      coalesce(sum(d.amount) filter (where d.type = 'dispute' and d.opened_on >= today - 90), 0) as dispute_value_90,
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
    coalesce(t.visa_online_mtd, 0)::numeric, coalesce(t.mc_payments_last_month, 0)::numeric,
    t.last_day, t.last_loaded_at
  from public.merchants m
  left join totals t on t.merchant_id = m.id
  left join failed f on f.merchant_id = m.id
  left join disp d on d.merchant_id = m.id
  where m.workspace_id = p_ws
$$;
grant execute on function public.merchant_metrics(uuid) to anon, authenticated, service_role;

create or replace function public.q_largest_uncovered(p_ws uuid) returns table (merchant text, exposure_eur numeric, reserve_eur numeric, uncovered_eur numeric)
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
    sum(amount) filter (where type = 'dispute' and opened_on >= current_date - 90) as dispute_value_90,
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
      + coalesce(d.dispute_value_90, 0) * (1 - coalesce(case when d.won + d.lost >= 10 then d.won::numeric / (d.won + d.lost) end, p.win_rate, 0))
      + coalesce(s.refunds_30, 0)
      + m.negative_balance as ead,
    coalesce(r.balance, 0) as reserve
  from v_merchants m
  cross join portfolio p
  left join sales s on s.merchant_id = m.id
  left join disp d on d.merchant_id = m.id
  left join v_reserves r on r.merchant_id = m.id
  where m.workspace_id = p_ws and m.status = 'active'
)
select name as merchant, round(ead) as exposure_eur, round(reserve) as reserve_eur,
  round(greatest(0, ead - reserve)) as uncovered_eur
from exposure
order by uncovered_eur desc
limit 10
$q$;

-- ---------------------------------------------------------------------------
-- One transaction per action. Each function checks who is acting, writes the change and its audit entry.
-- Only the server may call them; it runs the full rules first and explains any refusal.
-- ---------------------------------------------------------------------------
create or replace function public.log_event(p_actor uuid, p_workspace uuid, p_roles public.app_role[], p_action text, p_entity text, p_entity_id text,
  p_merchant uuid, p_before jsonb, p_after jsonb, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.profiles; r public.app_role;
begin
  select * into a from profiles where id = p_actor and workspace_id = p_workspace;
  select role into r from user_roles where user_id = p_actor and role = any(p_roles) order by role limit 1;
  if a.id is null or r is null then raise exception 'forbidden'; end if;
  insert into audit_events(workspace_id, actor_id, actor_name, actor_role, action, entity, entity_id, merchant_id, before, after, reason)
    values (p_workspace, p_actor, a.display_name, r::text, p_action, p_entity, p_entity_id, p_merchant, p_before, p_after, p_reason);
end $$;

create or replace function public.commit_decision(p_actor uuid, p_workspace uuid, p_id uuid, p_values jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.decisions; v public.decisions; v_ref text; v_name text; v_id uuid := p_id;
begin
  select display_name into v_name from profiles where id = p_actor and workspace_id = p_workspace;
  v := jsonb_populate_record(null::public.decisions, p_values);
  if p_id is null then
    perform pg_advisory_xact_lock(hashtext('decision:' || p_workspace));
    select 'DEC-' || lpad((coalesce(max(substr(ref, 5)::integer), 0) + 1)::text, 4, '0') into v_ref from decisions where workspace_id = p_workspace;
    insert into decisions(workspace_id, merchant_id, ref, kind, proposal, evidence_ids, reason, snapshot_date, snapshot, dispute_id, ai_draft_id, maker_id, maker_name, status)
      values (p_workspace, v.merchant_id, v_ref, v.kind, v.proposal, coalesce(v.evidence_ids, '{}'), v.reason, v.snapshot_date, v.snapshot, v.dispute_id, v.ai_draft_id, p_actor, v_name, 'Draft')
      returning id into v_id;
    perform log_event(p_actor, p_workspace, '{owner,risk_lead,risk_analyst,disputes_specialist}', 'decision.created', 'decision', v_ref, v.merchant_id, null,
      jsonb_build_object('status', 'Draft', 'kind', v.kind, 'proposal', v.proposal), v.reason);
  else
    select * into d from decisions where id = p_id and workspace_id = p_workspace for update;
    if not found or d.status not in ('Draft', 'Returned') or d.merchant_id <> v.merchant_id then raise exception 'invalid_status'; end if;
    if d.maker_id <> p_actor and not d.rel then raise exception 'forbidden'; end if;
    v_ref := d.ref;
    update decisions set kind = v.kind, proposal = v.proposal, evidence_ids = coalesce(v.evidence_ids, '{}'), reason = v.reason, snapshot_date = v.snapshot_date, snapshot = v.snapshot,
      dispute_id = v.dispute_id, ai_draft_id = v.ai_draft_id, maker_id = p_actor, maker_name = v_name, rel = false, status = 'Draft',
      created_at = coalesce(v.created_at, d.created_at), submitted_at = null, checker_id = null, checker_name = null, review_reason = null, decided_at = null
      where id = p_id;
    perform log_event(p_actor, p_workspace, '{owner,risk_lead,risk_analyst,disputes_specialist}', 'decision.updated', 'decision', v_ref, v.merchant_id,
      jsonb_build_object('proposal', d.proposal, 'snapshot_date', p_values->'previous_snapshot_date', 'status', d.status),
      jsonb_build_object('proposal', v.proposal, 'snapshot_date', v.snapshot_date, 'status', 'Draft'), v.reason);
  end if;
  return jsonb_build_object('id', v_id, 'ref', v_ref);
end $$;

create or replace function public.commit_submit(p_actor uuid, p_workspace uuid, p_decision uuid, p_snapshot_date date, p_created_at timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare d public.decisions;
begin
  select * into d from decisions where id = p_decision and workspace_id = p_workspace for update;
  if not found or d.status not in ('Draft', 'Returned') then raise exception 'invalid_status'; end if;
  if d.maker_id <> p_actor and not d.rel then raise exception 'forbidden'; end if;
  update decisions set status = 'Submitted', maker_id = p_actor, maker_name = (select display_name from profiles where id = p_actor), rel = false,
    snapshot_date = p_snapshot_date, created_at = p_created_at, submitted_at = now(), checker_id = null, checker_name = null, review_reason = null, decided_at = null
    where id = p_decision;
  perform log_event(p_actor, p_workspace, '{owner,risk_lead,risk_analyst,disputes_specialist}', 'decision.submitted', 'decision', d.ref, d.merchant_id,
    jsonb_build_object('status', d.status), jsonb_build_object('status', 'Submitted', 'evidence', d.evidence_ids), d.reason);
  return d.ref;
end $$;

create or replace function public.commit_evidence(p_actor uuid, p_workspace uuid, p_dispute uuid, p_type text, p_stored_date date, p_shown_date date, p_text text) returns text
language plpgsql security definer set search_path = public as $$
declare d public.disputes; v_ref text;
begin
  select * into d from disputes where id = p_dispute and workspace_id = p_workspace;
  if not found then raise exception 'not_found'; end if;
  perform pg_advisory_xact_lock(hashtext('evidence:' || p_workspace));
  select 'EV-' || lpad((coalesce(max(substr(ref, 4)::integer), 0) + 1)::text, 4, '0') into v_ref from evidence where workspace_id = p_workspace;
  insert into evidence(id, workspace_id, merchant_id, dispute_id, ref, type, dated_on, rel, text)
    values (gen_random_uuid(), p_workspace, d.merchant_id, d.id, v_ref, p_type, p_stored_date, d.rel, p_text);
  perform log_event(p_actor, p_workspace, '{owner,risk_lead,risk_analyst,disputes_specialist}', 'dispute.evidence_added', 'dispute', d.ref, d.merchant_id, null,
    jsonb_build_object('evidence', v_ref, 'type', p_type, 'dated_on', p_shown_date), null);
  return v_ref;
end $$;

create or replace function public.commit_dispute_sent(p_actor uuid, p_workspace uuid, p_dispute uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d public.disputes;
begin
  select * into d from disputes where id = p_dispute and workspace_id = p_workspace for update;
  if not found or d.status <> 'ready_to_send' then raise exception 'invalid_status'; end if;
  update disputes set status = 'sent', sent_at = now(), sent_by_name = (select display_name from profiles where id = p_actor) where id = p_dispute;
  perform log_event(p_actor, p_workspace, '{owner,risk_lead,risk_analyst,disputes_specialist}', 'dispute.sent', 'dispute', d.ref, d.merchant_id,
    '{"status":"ready_to_send"}', '{"status":"sent"}', null);
  return d.ref;
end $$;

-- An AI memo is part of the record once its decision is submitted. A returned decision opens it again.
create or replace function public.ai_drafts_locked() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from decisions where ai_draft_id = old.id and status in ('Submitted', 'Approved', 'Rejected')) then
    raise exception 'locked: this draft belongs to a submitted decision' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ai_drafts_locked on public.ai_drafts;
create trigger ai_drafts_locked before update of text, edited_text, status, cited_evidence_ids, snapshot, snapshot_date on public.ai_drafts
  for each row execute function public.ai_drafts_locked();

-- ---------------------------------------------------------------------------
-- Thresholds follow the four-eyes rule: one person proposes, a different one approves.
-- ---------------------------------------------------------------------------
create table if not exists public.setting_changes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  rel boolean not null default false,
  key text not null,
  old_value numeric not null,
  new_value numeric not null,
  reason text not null check (length(btrim(reason)) >= 3),
  maker_id uuid not null,
  maker_name text not null,
  status text not null default 'Submitted' check (status in ('Submitted', 'Approved', 'Rejected')),
  checker_id uuid,
  checker_name text,
  review_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  foreign key (workspace_id, key) references public.settings (workspace_id, key),
  constraint two_people check (status = 'Submitted' or (checker_id is not null and checker_id <> maker_id))
);
create unique index if not exists setting_changes_one_open on public.setting_changes (workspace_id, key) where status = 'Submitted';
alter table public.setting_changes enable row level security;
revoke all on public.setting_changes from anon, authenticated;
grant select on public.setting_changes to anon, authenticated;
grant all on public.setting_changes to service_role;
drop policy if exists "Visitors read demo rows" on public.setting_changes;
create policy "Visitors read demo rows" on public.setting_changes for select to anon using (workspace_id in (select public.demo_workspace_ids()));
drop policy if exists "Users read demo rows and their workspace rows" on public.setting_changes;
create policy "Users read demo rows and their workspace rows" on public.setting_changes for select to authenticated using (workspace_id in (select public.readable_workspace_ids()));
create or replace view public.v_setting_changes with (security_invoker = true) as
  select c.id, c.workspace_id, c.key, c.old_value, c.new_value, c.reason, c.maker_id, c.maker_name, c.status, c.checker_id, c.checker_name, c.review_reason,
    c.created_at + case when c.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as created_at,
    c.decided_at + case when c.rel then make_interval(days => current_date - w.anchor_date) else interval '0' end as decided_at
  from public.setting_changes c join public.workspaces w on w.id = c.workspace_id;
grant select on public.v_setting_changes to anon, authenticated, service_role;

create or replace function public.propose_setting(p_actor uuid, p_workspace uuid, p_key text, p_value numeric, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.settings;
begin
  select * into s from settings where workspace_id = p_workspace and key = p_key for update;
  if not found then raise exception 'not_found'; end if;
  if s.value = p_value then raise exception 'unchanged'; end if;
  insert into setting_changes(workspace_id, key, old_value, new_value, reason, maker_id, maker_name)
    values (p_workspace, p_key, s.value, p_value, p_reason, p_actor, (select display_name from profiles where id = p_actor));
  perform log_event(p_actor, p_workspace, '{owner,risk_lead}', 'setting.proposed', 'setting', p_key, null, jsonb_build_object('value', s.value), jsonb_build_object('value', p_value), p_reason);
end $$;

create or replace function public.review_setting(p_actor uuid, p_workspace uuid, p_change uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.setting_changes; s public.settings;
begin
  select * into c from setting_changes where id = p_change and workspace_id = p_workspace for update;
  if not found or c.status <> 'Submitted' then raise exception 'invalid_status'; end if;
  if c.maker_id = p_actor then raise exception 'same_person'; end if;
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'review_reason_missing'; end if;
  select * into s from settings where workspace_id = p_workspace and key = c.key for update;
  if p_approve then
    if s.value <> c.old_value then raise exception 'changed_since'; end if;
    update settings set value = c.new_value where workspace_id = p_workspace and key = c.key;
  end if;
  update setting_changes set status = case when p_approve then 'Approved' else 'Rejected' end, checker_id = p_actor,
    checker_name = (select display_name from profiles where id = p_actor), review_reason = p_reason, decided_at = now() where id = p_change;
  perform log_event(p_actor, p_workspace, '{owner,risk_lead}', case when p_approve then 'setting.approved' else 'setting.rejected' end, 'setting', c.key, null,
    jsonb_build_object('value', s.value), jsonb_build_object('value', case when p_approve then c.new_value else s.value end), p_reason);
end $$;

create or replace function public.commit_review(
  p_actor uuid, p_workspace uuid, p_decision uuid, p_status text, p_reason text,
  p_reserve jsonb default null
) returns text
language plpgsql security definer set search_path = public as $$
declare d public.decisions; a public.profiles; r public.app_role; w public.workspaces; before_effect jsonb; after_effect jsonb; delta integer;
begin
  select * into a from profiles where id = p_actor and workspace_id = p_workspace;
  select role into r from user_roles where user_id = p_actor and role in ('owner','risk_lead') order by role limit 1;
  select * into w from workspaces where id = p_workspace and not is_demo;
  if a.id is null or r is null or w.id is null then raise exception 'forbidden'; end if;
  select * into d from decisions where id = p_decision and workspace_id = p_workspace for update;
  if not found or d.status <> 'Submitted' then raise exception 'invalid_status'; end if;
  if d.maker_id = p_actor then raise exception 'same_person'; end if;
  if p_status not in ('Approved','Returned','Rejected') or length(btrim(p_reason)) < 3 then raise exception 'invalid_review'; end if;
  delta := case when d.rel then current_date - w.anchor_date else 0 end;
  -- Fix seed dates when a human acts. The guard checks the now-current snapshot.
  update decisions set status = p_status, checker_id = p_actor, checker_name = a.display_name,
    review_reason = p_reason, decided_at = now(), rel = false,
    snapshot_date = snapshot_date + delta,
    created_at = created_at + make_interval(days => delta), submitted_at = submitted_at + make_interval(days => delta)
  where id = d.id;
  if p_status = 'Approved' then
    if d.kind in ('reserve','limit','payout_delay') then
      if p_reserve is null then raise exception 'missing_effect'; end if;
      select to_jsonb(x) into before_effect from reserves x where merchant_id = d.merchant_id;
      insert into reserves(workspace_id,merchant_id,type,percentage,days_held,balance,payout_delay_days,monthly_sales_limit,target_balance,build_days,building_since,updated_at)
        values (p_workspace,d.merchant_id,p_reserve->>'type',(p_reserve->>'percentage')::numeric,
          (p_reserve->>'days_held')::integer,(p_reserve->>'balance')::numeric,(p_reserve->>'payout_delay_days')::integer,
          (p_reserve->>'monthly_sales_limit')::numeric,
          (p_reserve->>'target_balance')::numeric,coalesce((p_reserve->>'build_days')::integer,0),current_date,now())
        on conflict(merchant_id) do update set type=excluded.type,percentage=excluded.percentage,days_held=excluded.days_held,
          balance=excluded.balance,payout_delay_days=excluded.payout_delay_days,monthly_sales_limit=excluded.monthly_sales_limit,
          target_balance=excluded.target_balance,build_days=excluded.build_days,building_since=excluded.building_since,updated_at=now();
      after_effect := p_reserve;
    elsif d.kind = 'close_account' then
      update merchants set status='closed' where id=d.merchant_id;
      after_effect := '{"merchant_status":"closed"}';
    elsif d.kind = 'dispute_reply' then
      if d.dispute_id is null then raise exception 'missing_dispute'; end if;
      update disputes set status=case when d.proposal->>'action'='accept_loss' then 'accepted' else 'ready_to_send' end,
        outcome=case when d.proposal->>'action'='accept_loss' then 'lost' else outcome end where id=d.dispute_id and merchant_id=d.merchant_id;
      after_effect := jsonb_build_object('dispute_action',d.proposal->>'action');
    elsif d.kind = 'score_override' then
      update score_results set override_band=d.proposal->>'band',override_reason=d.reason
      where id=(select id from score_results where merchant_id=d.merchant_id order by scored_on desc,id desc limit 1);
      after_effect := d.proposal;
    end if;
  end if;
  insert into audit_events(workspace_id,actor_id,actor_name,actor_role,action,entity,entity_id,merchant_id,before,after,reason)
    values(p_workspace,p_actor,a.display_name,r::text,'decision.'||lower(p_status),'decision',d.ref,d.merchant_id,
      jsonb_build_object('status',d.status,'effect',before_effect),jsonb_build_object('status',p_status,'effect',after_effect),p_reason);
  return d.ref;
end $$;

create or replace function public.commit_access(p_actor uuid,p_email text,p_action text,p_role public.app_role default null)
returns void language plpgsql security definer set search_path=public as $$
declare a public.profiles; e public.allowed_emails;
begin
  select * into a from profiles where id=p_actor;
  if a.id is null or not has_role(p_actor,'owner') then raise exception 'forbidden'; end if;
  select * into e from allowed_emails where email=p_email for update;
  if e.email is null or e.role='owner' then raise exception 'invalid_entry'; end if;
  if p_action='role' then
    if p_role is null or p_role='owner' then raise exception 'invalid_role'; end if;
    update allowed_emails set role=p_role where email=p_email;
  elsif p_action='revoke' then
    update allowed_emails set revoked_at=now() where email=p_email;
  elsif p_action='restore' then
    update allowed_emails set revoked_at=null where email=p_email;
  else raise exception 'invalid_action'; end if;
  if e.user_id is not null then
    delete from user_roles where user_id=e.user_id and role<>'owner';
    if p_action='restore' or (p_action='role' and e.revoked_at is null) then
      insert into user_roles(user_id,role) values(e.user_id,case when p_action='role' then p_role else e.role end);
    end if;
  end if;
  insert into audit_events(workspace_id,actor_id,actor_name,actor_role,action,entity,entity_id,before,after)
    values(a.workspace_id,p_actor,a.display_name,'owner',case p_action when 'revoke' then 'access.revoked' when 'restore' then 'access.restored' else 'access.role_changed' end,'access',p_email,
      jsonb_build_object('role',e.role,'revoked',e.revoked_at is not null),jsonb_build_object('role',coalesce(p_role,e.role),'revoked',p_action='revoke'));
end $$;

do $$
declare f text;
begin
  foreach f in array array['log_event(uuid,uuid,public.app_role[],text,text,text,uuid,jsonb,jsonb,text)', 'commit_decision(uuid,uuid,uuid,jsonb)',
    'commit_submit(uuid,uuid,uuid,date,timestamptz)', 'commit_evidence(uuid,uuid,uuid,text,date,date,text)', 'commit_dispute_sent(uuid,uuid,uuid)',
    'propose_setting(uuid,uuid,text,numeric,text)', 'review_setting(uuid,uuid,uuid,boolean,text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  execute 'revoke execute on function public.ai_drafts_locked() from public, anon, authenticated';
end $$;

-- ---------------------------------------------------------------------------
-- A workspace can be retired: nobody reads it or joins it, and its audit log stays exactly as written.
-- ---------------------------------------------------------------------------
alter table public.workspaces add column if not exists retired_at timestamptz;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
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
    (select id from public.workspaces where not is_demo and retired_at is null order by anchor_date limit 1)
  );
  if v_row.role <> 'owner' then
    insert into public.user_roles (user_id, role) values (new.id, v_row.role);
  end if;
  update public.allowed_emails set user_id = new.id, registered_at = now() where email = v_row.email;
  return new;
end $$;
