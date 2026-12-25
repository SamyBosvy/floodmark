-- Run once, after 2026-12-25-demo-corrections.sql. The same corrections for the private workspace, without the example
-- tasks and notes, and the evidence missing from three sent replies in both workspaces.
do $$
declare
  ws constant uuid := '00000000-0000-4000-8000-0000000000a2';
  anchor constant date := '2026-12-22';
  r record; joined date; span int; n int;
begin
  if not exists (select 1 from workspaces where id = ws and not is_demo and retired_at is null and anchor_date = anchor) then raise exception 'not the private workspace'; end if;
  if exists (select 1 from profiles) then raise exception 'people have joined: this script is for the seed data only'; end if;
  if exists (select 1 from audit_events where workspace_id = ws and action in ('task.added', 'dispute.sent')) then raise exception 'already run'; end if;

  -- 1. Five decisions came before their merchant had joined: the merchant joined earlier, and sold from that day.
  for r in select m.id, m.onboarded_on as was, d.created_at::date - v.days as joined
    from (values ('DEC-0001', 50), ('DEC-0002', 40), ('DEC-0004', 55), ('DEC-0005', 48), ('DEC-0007', 52)) v(ref, days)
    join decisions d on d.workspace_id = ws and d.ref = v.ref join merchants m on m.id = d.merchant_id
  loop
    if r.joined >= r.was then raise exception 'unexpected joining date'; end if;
    span := ((anchor - r.was) / 7) * 7;
    -- Each earlier day repeats a later one of the same weekday, at 80% of the payments.
    insert into daily_totals(workspace_id, merchant_id, day, channel, payment_count, sales_eur, refunds_eur, failed_payments, share_delivered_later, avg_days_to_delivery, loaded_at, visa_payments)
      select ws, r.id, g.day, t.channel, c.n, round(t.sales_eur * c.n / nullif(t.payment_count, 0), 2), round(t.refunds_eur * c.n / nullif(t.payment_count, 0), 2),
        round(t.failed_payments * 0.8), t.share_delivered_later, t.avg_days_to_delivery, t.loaded_at - make_interval(days => t.day - g.day), least(c.n, round(t.visa_payments * 0.8)::int)
      from (select x::date as day from generate_series(r.joined, r.was - 1, interval '1 day') x) g
      join daily_totals t on t.merchant_id = r.id and t.day = r.was + (((g.day - r.was) % span) + span) % span
      cross join lateral (select greatest(1, round(t.payment_count * 0.8))::int as n) c
      where t.payment_count > 0;
    update merchants set onboarded_on = r.joined where id = r.id;
    update score_results s set points = jsonb_set(s.points, '{tenure}', to_jsonb(p.now)), total = s.total - p.was + p.now
      from (select x.id, (x.points->>'tenure')::int as was, case when q.m < 3 then 20 when q.m < 6 then 16 when q.m < 12 then 12 else 8 end as now
        from score_results x cross join lateral (select (x.scored_on - r.joined) / 30.44 as m) q where x.merchant_id = r.id) p
      where s.id = p.id;
  end loop;
  if exists (select 1 from score_results where workspace_id = ws and band <> case when total <= 32 then 'A' when total <= 64 then 'B' when total <= 96 then 'C' when total <= 128 then 'D' else 'E' end) then
    raise exception 'a band would change';
  end if;

  -- 2. Disputed payments made before the merchant joined move to its first days, with their evidence.
  for r in select d.id, d.payment_date, d.opened_on, m.onboarded_on + 1 as paid from disputes d join merchants m on m.id = d.merchant_id
    where d.workspace_id = ws and d.payment_date < m.onboarded_on
  loop
    if r.paid >= r.opened_on then raise exception 'no room for the payment date'; end if;
    update evidence set dated_on = least(r.opened_on - 1, dated_on + (r.paid - r.payment_date)) where dispute_id = r.id;
    update disputes set payment_date = r.paid where id = r.id;
  end loop;

  -- 3. Complete evidence does not always win, and a gap does not always lose. Outcomes are swapped in pairs with the same
  --    reason, inside one merchant where its own win rate counts (10 decided or more), so no win rate moves.
  with decided as (
    select d.id, d.reason, d.outcome, d.ref,
      case when count(*) over (partition by d.merchant_id) >= 10 then d.merchant_id::text else 'others' end as grp,
      exists (select 1 from evidence e where e.dispute_id = d.id) as has_evidence, d.status
    from disputes d where d.workspace_id = ws and d.type = 'dispute' and d.outcome is not null),
  ranked as (
    select *, row_number() over (partition by grp, reason, outcome order by (outcome = 'lost' and not has_evidence), md5(ref)) as k,
      count(*) filter (where outcome = 'won') over (partition by grp, reason) as wins
    from decided where status = 'closed'),
  pairs as (
    select w.id as won_id, l.id as lost_id from ranked w join ranked l on l.grp = w.grp and l.reason = w.reason and l.k = w.k and l.outcome = 'lost'
    where w.outcome = 'won' and w.k <= round(w.wins * 0.13)),
  swap as (select won_id as id, 'lost' as outcome from pairs union all select lost_id, 'won' from pairs)
  update disputes d set outcome = s.outcome from swap s where s.id = d.id;
  get diagnostics n = row_count;
  if n < 20 then raise exception 'too few outcomes changed: %', n; end if;

  -- 4. When the seven replies were sent. The day comes from the log, because the log moves on with the demo.
  insert into audit_events(workspace_id, rel, at, actor_name, actor_role, action, entity, entity_id, merchant_id, before, after)
    select ws, true, v.at::timestamptz, 'Aoife Brennan', 'disputes_specialist', 'dispute.sent', 'dispute', d.ref, d.merchant_id, '{"status":"ready_to_send"}', '{"status":"sent"}'
    from (values ('DP-0496', '2026-12-04 10:12+00'), ('DP-0530', '2026-12-14 14:35+00'), ('DP-0542', '2026-12-16 09:20+00'), ('DP-0546', '2026-12-17 11:05+00'),
      ('DP-0578', '2026-12-18 15:40+00'), ('DP-0577', '2026-12-21 09:50+00'), ('DP-0642', '2026-12-21 15:30+00')) v(ref, at)
    join disputes d on d.workspace_id = ws and d.ref = v.ref and d.status = 'sent' and d.opened_on <= v.at::date order by v.at;
  get diagnostics n = row_count;
  if n <> 7 then raise exception 'expected 7 sent replies, got %', n; end if;

  -- 5. In both workspaces, three of those replies lacked evidence the desk requires before sending.
  insert into evidence(id, workspace_id, merchant_id, dispute_id, rel, ref, type, dated_on, text)
    select gen_random_uuid(), d.workspace_id, d.merchant_id, d.id, true, v.ev, v.type, d.payment_date + v.days, v.text
    from (values
      ('DP-0496', 'EV-0564', 'product_description', 0, 'Product page as shown at the time of the order, with photos and dimensions.'),
      ('DP-0546', 'EV-0565', 'product_description', 0, 'Product page as shown at the time of the order, with photos and dimensions.'),
      ('DP-0577', 'EV-0566', 'delivery_record', 4, 'Courier scan: delivered and signed for at the address given at checkout.')) v(ref, ev, type, days, text)
    join disputes d on d.ref = v.ref and d.status = 'sent' and d.workspace_id in (ws, '00000000-0000-4000-8000-0000000000d1')
    where not exists (select 1 from evidence e where e.dispute_id = d.id and e.type = v.type);
  get diagnostics n = row_count;
  if n <> 6 then raise exception 'expected 6 pieces of evidence, got %', n; end if;

  if exists (select 1 from disputes d join merchants m on m.id = d.merchant_id where d.workspace_id = ws and d.payment_date < m.onboarded_on)
    or exists (select 1 from decisions d join merchants m on m.id = d.merchant_id where d.workspace_id = ws and d.created_at::date < m.onboarded_on) then
    raise exception 'dates still clash';
  end if;
end $$;
