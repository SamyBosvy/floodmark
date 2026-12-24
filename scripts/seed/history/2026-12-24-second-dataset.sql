-- Run once, after migration 0003. Moves both seed datasets to new workspaces with a corrected history.
-- The audit log is append-only, so nothing in it is edited or removed: the first logs stay exactly as they were
-- written, in two retired workspaces nobody can open, and the corrected logs start in the new ones.
do $$
declare
  w record; t text; x jsonb; ines uuid; tomasz uuid; helene uuid; maas uuid; act_ uuid;
  person constant jsonb := '{"ines":["Inès Carvalho","risk_analyst"],"tomasz":["Tomasz Wrona","risk_lead"],"helene":["Hélène Marchetti","owner"]}';
begin
  if exists (select 1 from profiles) then raise exception 'people have joined: this script is for the seed data only'; end if;
  for w in select * from (values
    ('00000000-0000-4000-8000-0000000000d0'::uuid, '00000000-0000-4000-8000-0000000000d1'::uuid),
    ('00000000-0000-4000-8000-0000000000a1'::uuid, '00000000-0000-4000-8000-0000000000a2'::uuid)) v(o, n)
  loop
    insert into workspaces(id, name, is_demo, anchor_date) select w.n, name, is_demo, anchor_date from workspaces where id = w.o;
    foreach t in array array['merchants','daily_totals','disputes','evidence','reserves','score_results','ai_drafts','decisions','settings'] loop
      execute format('update %I set workspace_id = $1 where workspace_id = $2', t) using w.n, w.o;
    end loop;
    update workspaces set name = name || ' (first dataset, retired)', is_demo = false, retired_at = now() where id = w.o;

    select maker_id into ines from decisions where workspace_id = w.n and ref = 'DEC-0001';
    select checker_id into tomasz from decisions where workspace_id = w.n and ref = 'DEC-0001';
    select checker_id into helene from decisions where workspace_id = w.n and ref = 'DEC-0005';
    select id into strict maas from merchants where workspace_id = w.n and name = 'Maasstad Travel';

    -- What was approved is what is in force today.
    update decisions set merchant_id = maas where workspace_id = w.n and ref = 'DEC-0006';
    update evidence set merchant_id = maas where workspace_id = w.n and ref = 'EV-0545';
    update decisions set created_at = created_at - interval '8 days' where workspace_id = w.n and ref = 'DEC-0007';
    update decisions set maker_id = tomasz, maker_name = 'Tomasz Wrona', checker_id = helene, checker_name = 'Hélène Marchetti' where workspace_id = w.n and ref = 'DEC-0011';
    update decisions set review_reason = 'The evidence ID for the delivery times is missing. Add it and resubmit.' where workspace_id = w.n and ref in ('DEC-0003', 'DEC-0013');
    insert into reserves(workspace_id, merchant_id, type, percentage, days_held, balance, payout_delay_days)
      select w.n, m.id, r.type, r.pct, r.days, r.balance, r.delay
      from (values ('Daan Bakker Yoga Online','fixed',0,0,6700,0), ('Loire Campus','rolling',0.1,60,10151.29,0), ('Bastien Barbier Tea Club','fixed',0,0,500,0),
        ('Alfama Joinery','fixed',0,0,60100,0), ('Solène Moreau Guided Walks','fixed',0,0,54900,0), ('Solène Chevalier Cabinetmaker','rolling',0.1,60,14535.55,0),
        ('Tatry Monthly','rolling',0.05,60,1486.57,5), ('Cévennes Voyages','fixed',0,0,10927.17,5)) r(name, type, pct, days, balance, delay)
      join merchants m on m.workspace_id = w.n and m.name = r.name
      on conflict (merchant_id) do update set type = excluded.type, percentage = excluded.percentage, days_held = excluded.days_held,
        balance = excluded.balance, payout_delay_days = excluded.payout_delay_days, updated_at = now();

    -- The corrected log: every entry that was right, then the ones that were not.
    insert into audit_events(workspace_id, rel, at, actor_id, actor_name, actor_role, action, entity, entity_id, merchant_id, before, after, reason)
      select w.n, rel, at, actor_id, actor_name, actor_role, action, entity, entity_id,
        case when entity_id = 'DEC-0006' then maas else merchant_id end, before, after,
        case when entity_id in ('DEC-0003', 'DEC-0013') and action = 'decision.returned' then 'The evidence ID for the delivery times is missing. Add it and resubmit.' else reason end
      from audit_events where workspace_id = w.o and coalesce(entity_id, '') not in ('DEC-0011', 'nw_act') and entity <> 'score'
        and not (entity_id = 'DEC-0007' and action in ('decision.created', 'decision.blocked')) order by at, id;
    for x in select * from jsonb_array_elements('[
      ["2026-09-09T09:12Z","ines","decision.created","DEC-0007",null,{"status":"Draft","kind":"reserve","proposal":{"type":"fixed","amount":500}},"Future-delivery exposure is well above the reserve held, and the merchant''s band moved up this quarter."],
      ["2026-09-17T09:21Z","ines","decision.blocked","DEC-0007",{"status":"Draft"},{"attempted":"submit","blocks":["stale_snapshot"],"detail":[{"age":9,"max":7}]},"Submission refused: the data snapshot was 9 days old."],
      ["2026-09-17T09:33Z","ines","decision.updated","DEC-0007",{"status":"Draft","snapshot_age_days":9},{"status":"Draft","snapshot_age_days":1,"proposal":{"type":"fixed","amount":500}},"Future-delivery exposure is well above the reserve held, and the merchant''s band moved up this quarter."],
      ["2026-10-23T09:12Z","tomasz","decision.created","DEC-0011",null,{"status":"Draft","kind":"reserve","proposal":{"type":"fixed","amount":54900}},"Delivery times have lengthened while the reserve stayed flat; the target for this band is not met."],
      ["2026-10-23T09:40Z","tomasz","decision.submitted","DEC-0011",{"status":"Draft"},{"status":"Submitted","evidence":["EV-0550"]},"Delivery times have lengthened while the reserve stayed flat; the target for this band is not met."],
      ["2026-10-23T11:20Z","tomasz","decision.blocked","DEC-0011",{"status":"Submitted"},{"attempted":"approve","blocks":["same_person"],"detail":[{}]},"Approval refused: maker and checker were the same person."],
      ["2026-10-24T14:05Z","helene","decision.approved","DEC-0011",{"status":"Submitted"},{"status":"Approved"},"Agreed. The exposure calculation is current and the reason is specific."],
      ["2026-11-11T16:30Z","helene","setting.proposed","nw_act",{"value":0.01},{"value":0.009},"Act earlier: two merchants crossed 1% before a reserve was agreed."],
      ["2026-11-12T10:02Z","tomasz","setting.approved","nw_act",{"value":0.01},{"value":0.009},"Checked against the last six months: it would have warned us three weeks earlier."],
      ["2026-12-21T17:10Z","helene","setting.proposed","nw_min_events",{"value":3},{"value":5},"At three events, one bad week flags a merchant with no pattern behind it. Five keeps the early warning and cuts the noise."]
    ]'::jsonb) loop
      act_ := case x->>1 when 'ines' then ines when 'tomasz' then tomasz else helene end;
      insert into audit_events(workspace_id, rel, at, actor_id, actor_name, actor_role, action, entity, entity_id, merchant_id, before, after, reason)
        values (w.n, true, (x->>0)::timestamptz, act_, person->(x->>1)->>0, person->(x->>1)->>1, x->>2, split_part(x->>2, '.', 1), x->>3,
          (select merchant_id from decisions where workspace_id = w.n and ref = x->>3), nullif(x->4, 'null'), x->5, x->>6);
    end loop;
    insert into setting_changes(workspace_id, rel, key, old_value, new_value, reason, maker_id, maker_name, created_at)
      values (w.n, true, 'nw_min_events', 3, 5, 'At three events, one bad week flags a merchant with no pattern behind it. Five keeps the early warning and cuts the noise.', helene, 'Hélène Marchetti', '2026-12-21T17:10Z');
  end loop;

  -- Card payments split by network: 58% Visa, the same share as in the disputes. Same formula as visaPayments() in generate.ts.
  update daily_totals set visa_payments = least(payment_count, (payment_count * 58 + ((day - date '2000-01-01') * 37 + payment_count * 17 + case when channel = 'online' then 50 else 0 end) % 100) / 100)
    where channel <> 'invoice';

  -- Real sources for the scheme rules, read on 24 December 2026.
  update settings s set source = v.label || ' ' || v.url, checked_on = '2026-12-24', rel = false
  from (select key, label, case when key like 'mc_%' then 'https://www.jpmorgan.com/directdoc/mastercard-excessive-chargeback-program-guide.pdf'
      else 'https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf' end as url
    from (values
      ('visa_merchant_ratio', 'Visa Acquirer Monitoring Program fact sheet: "excessive" merchants in the EU from 1 April 2026.'),
      ('visa_min_events', 'Visa Acquirer Monitoring Program fact sheet: minimum fraud reports and disputes in a month, for merchants and for acquirers.'),
      ('visa_portfolio_line_1', 'Visa Acquirer Monitoring Program fact sheet: acquirer portfolio "above standard".'),
      ('visa_portfolio_line_2', 'Visa Acquirer Monitoring Program fact sheet: acquirer portfolio "excessive".'),
      ('mc_ratio', 'Mastercard Excessive Chargeback Program, first tier, as published by J.P. Morgan for its merchants.'),
      ('mc_min_chargebacks', 'Mastercard Excessive Chargeback Program, first tier, as published by J.P. Morgan for its merchants.')) l(key, label)) v
  where s.key = v.key;
end $$;
