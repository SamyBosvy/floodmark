/**
 * The five saved read-only queries. The text here is what the SQL library screen shows
 * and what the database runs: scripts/build-migration.ts turns each entry into a function.
 * ":workspace" stands for the workspace the reader is in.
 * Disputes and daily totals are always aggregated separately before they are joined.
 */
export interface SavedQuery {
  id: "ratio_by_month" | "largest_uncovered" | "win_rate_by_reason" | "maker_equals_checker" | "band_vs_failed";
  fn: string;
  columns: Array<{ name: string; type: "text" | "numeric" | "date" | "bigint"; format: "text" | "eur" | "pct" | "num" | "month" }>;
  sql: string;
}

export const SAVED_QUERIES: SavedQuery[] = [
  {
    id: "ratio_by_month",
    fn: "q_dispute_ratio_by_month",
    columns: [
      { name: "merchant", type: "text", format: "text" },
      { name: "month", type: "date", format: "month" },
      { name: "online_payments", type: "numeric", format: "num" },
      { name: "disputes", type: "numeric", format: "num" },
      { name: "ratio", type: "numeric", format: "pct" },
    ],
    sql: `with payments as (
  select merchant_id, date_trunc('month', day)::date as month, sum(payment_count) as online_payments
  from v_daily_totals
  where workspace_id = :workspace and channel = 'online' and day >= current_date - 365
  group by merchant_id, date_trunc('month', day)
),
dispute_counts as (
  select merchant_id, date_trunc('month', opened_on)::date as month, count(*) as disputes
  from v_disputes
  where workspace_id = :workspace and opened_on >= current_date - 365
  group by merchant_id, date_trunc('month', opened_on)
)
select m.name as merchant, p.month, p.online_payments, coalesce(d.disputes, 0)::numeric as disputes,
  round(coalesce(d.disputes, 0)::numeric / nullif(p.online_payments, 0), 4) as ratio
from payments p
join v_merchants m on m.id = p.merchant_id
left join dispute_counts d on d.merchant_id = p.merchant_id and d.month = p.month
where coalesce(d.disputes, 0) > 0
order by p.month desc, ratio desc nulls last
limit 60`,
  },
  {
    id: "largest_uncovered",
    fn: "q_largest_uncovered",
    columns: [
      { name: "merchant", type: "text", format: "text" },
      { name: "exposure_eur", type: "numeric", format: "eur" },
      { name: "reserve_eur", type: "numeric", format: "eur" },
      { name: "uncovered_eur", type: "numeric", format: "eur" },
    ],
    sql: `with sales as (
  select merchant_id,
    sum(sales_eur) filter (where channel = 'online' and day >= current_date - 30) / 30 as avg_daily_online,
    sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= current_date - 30)
      / nullif(sum(sales_eur) filter (where channel = 'online' and day >= current_date - 30), 0) as share_later,
    sum(sales_eur * share_delivered_later * avg_days_to_delivery) filter (where channel = 'online' and day >= current_date - 30)
      / nullif(sum(sales_eur * share_delivered_later) filter (where channel = 'online' and day >= current_date - 30), 0) as days_to_delivery,
    sum(refunds_eur) filter (where day >= current_date - 30) as refunds_30
  from v_daily_totals
  where workspace_id = :workspace and day >= current_date - 90 and day < current_date
  group by merchant_id
),
disp as (
  select merchant_id,
    sum(amount) filter (where type = 'dispute' and opened_on >= current_date - 90) as dispute_value_90,
    count(*) filter (where outcome = 'won') as won,
    count(*) filter (where outcome = 'lost') as lost
  from v_disputes
  where workspace_id = :workspace and opened_on >= current_date - 365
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
  where m.workspace_id = :workspace and m.status = 'active'
)
select name as merchant, round(ead) as exposure_eur, round(reserve) as reserve_eur,
  round(greatest(0, ead - reserve)) as uncovered_eur
from exposure
order by uncovered_eur desc
limit 10`,
  },
  {
    id: "win_rate_by_reason",
    fn: "q_win_rate_by_reason",
    columns: [
      { name: "reason", type: "text", format: "text" },
      { name: "won", type: "numeric", format: "num" },
      { name: "lost", type: "numeric", format: "num" },
      { name: "win_rate", type: "numeric", format: "pct" },
    ],
    sql: `select reason,
  count(*) filter (where outcome = 'won')::numeric as won,
  count(*) filter (where outcome = 'lost')::numeric as lost,
  round(count(*) filter (where outcome = 'won')::numeric / nullif(count(*) filter (where outcome in ('won', 'lost')), 0), 4) as win_rate
from v_disputes
where workspace_id = :workspace and type = 'dispute'
group by reason
order by win_rate desc nulls last`,
  },
  {
    id: "maker_equals_checker",
    fn: "q_maker_equals_checker",
    columns: [
      { name: "decision", type: "text", format: "text" },
      { name: "status", type: "text", format: "text" },
      { name: "maker", type: "text", format: "text" },
      { name: "checker", type: "text", format: "text" },
    ],
    sql: `select ref as decision, status, maker_name as maker, checker_name as checker
from v_decisions
where workspace_id = :workspace and checker_id is not null and maker_id = checker_id
order by ref`,
  },
  {
    id: "band_vs_failed",
    fn: "q_band_vs_failed",
    columns: [
      { name: "band", type: "text", format: "text" },
      { name: "merchants", type: "numeric", format: "num" },
      { name: "failed", type: "numeric", format: "num" },
      { name: "failed_share", type: "numeric", format: "pct" },
    ],
    sql: `with last_score as (
  select distinct on (s.merchant_id) s.merchant_id, coalesce(s.override_band, s.band) as band
  from v_score_results s
  join v_merchants m on m.id = s.merchant_id
  where s.workspace_id = :workspace and (m.failed_on is null or s.scored_on < m.failed_on)
  order by s.merchant_id, s.scored_on desc
)
select l.band,
  count(*)::numeric as merchants,
  count(*) filter (where m.status = 'failed')::numeric as failed,
  round(count(*) filter (where m.status = 'failed')::numeric / count(*), 4) as failed_share
from last_score l
join v_merchants m on m.id = l.merchant_id
group by l.band
order by l.band`,
  },
];
