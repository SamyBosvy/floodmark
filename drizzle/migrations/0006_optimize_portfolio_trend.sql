-- Assign each day only to its (at most five) 30-day weekly windows.
-- For age >= 1: ceil((age - 30) / 7) = (age - 24) / 7 when positive;
-- clamp the lower bound to zero and the upper bound to week 39.
-- A fixed five-row series also avoids generate_series' 1000-row estimate
-- for variable bounds. No grants, RLS, timeout or view changes are needed.
CREATE OR REPLACE FUNCTION public.portfolio_trend(p_ws uuid)
RETURNS TABLE (merchant_id uuid, sales_30 numeric[], online_sales_30 numeric[], online_count_30 numeric[], late_sales_30 numeric[], late_days_30 numeric[], refunds_30 numeric[])
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH days AS MATERIALIZED (
    SELECT t.merchant_id, current_date - t.day AS age,
      sum(t.sales_eur) AS sales, sum(t.refunds_eur) AS refunds,
      sum(t.sales_eur) FILTER (WHERE t.channel = 'online') AS online,
      sum(t.payment_count) FILTER (WHERE t.channel = 'online') AS payments,
      sum(t.sales_eur * t.share_delivered_later) FILTER (WHERE t.channel = 'online') AS late,
      sum(t.sales_eur * t.share_delivered_later * t.avg_days_to_delivery) FILTER (WHERE t.channel = 'online') AS late_days
    FROM public.v_daily_totals t
    WHERE t.workspace_id = p_ws AND t.day >= current_date - 303 AND t.day < current_date
    GROUP BY t.merchant_id, t.day
  ), totals AS (
    SELECT d.merchant_id, (greatest(0, (d.age - 24) / 7) + w.step) AS i,
      sum(d.sales) AS sales, sum(d.online) AS online, sum(d.payments) AS payments,
      sum(d.late) AS late, sum(d.late_days) AS late_days, sum(d.refunds) AS refunds
    FROM days d
    CROSS JOIN generate_series(0, 4) AS w(step)
    WHERE greatest(0, (d.age - 24) / 7) + w.step <= least(39, (d.age - 1) / 7)
    GROUP BY d.merchant_id, (greatest(0, (d.age - 24) / 7) + w.step)
  ), points AS (
    SELECT m.id AS merchant_id, w.i, t.sales, t.online, t.payments, t.late, t.late_days, t.refunds
    FROM public.merchants m
    CROSS JOIN generate_series(0, 39) AS w(i)
    LEFT JOIN totals t ON t.merchant_id = m.id AND t.i = w.i
    WHERE m.workspace_id = p_ws
  )
  SELECT p.merchant_id,
    array_agg(round(coalesce(p.sales, 0), 2) ORDER BY p.i DESC),
    array_agg(round(coalesce(p.online, 0), 2) ORDER BY p.i DESC),
    array_agg(coalesce(p.payments, 0)::numeric ORDER BY p.i DESC),
    array_agg(round(coalesce(p.late, 0), 2) ORDER BY p.i DESC),
    array_agg(round(coalesce(p.late_days, 0), 2) ORDER BY p.i DESC),
    array_agg(round(coalesce(p.refunds, 0), 2) ORDER BY p.i DESC)
  FROM points p GROUP BY p.merchant_id
$$;