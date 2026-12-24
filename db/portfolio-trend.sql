-- Weekly totals per merchant for the trend charts: 40 points, oldest first, the last one today.
-- Each value covers the 30 days before its date, counted as merchant_metrics counts them.
-- Read-only, and it runs with the reader's own rights, so row-level security applies.
create or replace function public.portfolio_trend(p_ws uuid)
returns table (merchant_id uuid, sales_30 numeric[], online_sales_30 numeric[], online_count_30 numeric[], late_sales_30 numeric[], late_days_30 numeric[], refunds_30 numeric[])
language sql stable security invoker set search_path = public as $$
  with days as (
    select t.merchant_id, t.day,
      sum(t.sales_eur) as sales, sum(t.refunds_eur) as refunds,
      sum(t.sales_eur) filter (where t.channel = 'online') as online,
      sum(t.payment_count) filter (where t.channel = 'online') as payments,
      sum(t.sales_eur * t.share_delivered_later) filter (where t.channel = 'online') as late,
      sum(t.sales_eur * t.share_delivered_later * t.avg_days_to_delivery) filter (where t.channel = 'online') as late_days
    from public.v_daily_totals t
    where t.workspace_id = p_ws and t.day >= current_date - 303 and t.day < current_date
    group by t.merchant_id, t.day
  ),
  weeks as (select i, current_date - 7 * i as as_of from generate_series(0, 39) i),
  points as (
    select m.id as merchant_id, w.i,
      sum(d.sales) as sales, sum(d.online) as online, sum(d.payments) as payments, sum(d.late) as late, sum(d.late_days) as late_days, sum(d.refunds) as refunds
    from public.merchants m
    cross join weeks w
    left join days d on d.merchant_id = m.id and d.day >= w.as_of - 30 and d.day < w.as_of
    where m.workspace_id = p_ws
    group by m.id, w.i
  )
  select p.merchant_id,
    array_agg(round(coalesce(p.sales, 0), 2) order by p.i desc),
    array_agg(round(coalesce(p.online, 0), 2) order by p.i desc),
    array_agg(coalesce(p.payments, 0)::numeric order by p.i desc),
    array_agg(round(coalesce(p.late, 0), 2) order by p.i desc),
    array_agg(round(coalesce(p.late_days, 0), 2) order by p.i desc),
    array_agg(round(coalesce(p.refunds, 0), 2) order by p.i desc)
  from points p
  group by p.merchant_id
$$;
grant execute on function public.portfolio_trend(uuid) to anon, authenticated, service_role;
