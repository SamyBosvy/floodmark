import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Band, DisputeReason, KycTier, LegalForm, Points, Sector } from "@/lib/risk";

export type Db = SupabaseClient<Database>;
export type AppRole = "owner" | "risk_analyst" | "risk_lead" | "disputes_specialist" | "viewer";
export type DemoRole = "risk_analyst" | "risk_lead" | "disputes_specialist" | "auditor";
export const DEMO_WORKSPACE_ID = "00000000-0000-4000-8000-0000000000d1";

export interface MerchantRow {
  id: string;
  workspace_id: string;
  name: string;
  legal_form: LegalForm;
  sector: Sector;
  mcc: string;
  country: string;
  onboarded_on: string;
  kyc_tier: KycTier;
  health_score: number;
  status: "active" | "closed" | "failed";
  failed_on: string | null;
  negative_balance: number;
  negative_days_90: number;
  story: string | null;
}
export interface MetricsRow {
  merchant_id: string;
  online_sales_30: number;
  online_count_30: number;
  share_later: number;
  days_to_delivery: number;
  card_sales_90: number;
  card_sales_30: number;
  card_refunds_30: number;
  sales_30: number;
  refunds_30: number;
  sales_14: number;
  sales_prior_30: number;
  online_count_prior_60: number;
  online_count_mtd: number;
  online_sales_mtd: number;
  card_count_last_month: number;
  online_count_12m: number;
  failed_peak: number;
  failed_peak_day: string | null;
  failed_avg_30: number;
  dispute_value_90: number;
  disputes_won: number;
  disputes_lost: number;
  disputes_30: number;
  disputes_prior_60: number;
  visa_fraud_mtd: number;
  visa_disputes_mtd: number;
  mc_chargebacks_mtd: number;
  fraud_value_mtd: number;
  disputes_12m: number;
  open_disputes: number;
  /** Visa online payments this month, and Mastercard payments last month: what each scheme divides by. */
  visa_online_mtd: number;
  mc_payments_last_month: number;
  last_day: string | null;
  last_loaded_at: string | null;
}
export interface ReserveRow {
  id: string;
  merchant_id: string;
  type: "rolling" | "fixed";
  percentage: number;
  days_held: number;
  balance: number;
  payout_delay_days: number;
  monthly_sales_limit: number | null;
  updated_at: string;
  /** Where the balance is heading, and the day it gets there. Null once it is full. */
  target_balance?: number | null;
  full_on?: string | null;
}
export interface ScoreRow {
  id: string;
  merchant_id: string;
  scored_on: string;
  points: Points;
  total: number;
  band: Band;
  override_band: Band | null;
  override_reason: string | null;
}
export interface SettingRow {
  key: string;
  value: number;
  unit: "pct" | "num" | "days" | "x";
  kind: "scheme_rule" | "northwind_assumption";
  source: string;
  checked_on: string;
}
export interface SettingChangeRow {
  id: string;
  key: string;
  old_value: number;
  new_value: number;
  reason: string;
  maker_id: string;
  maker_name: string;
  status: "Submitted" | "Approved" | "Rejected";
  created_at: string;
}
export interface DailyRow {
  id: number;
  merchant_id: string;
  day: string;
  channel: "card_reader" | "online" | "invoice";
  payment_count: number;
  sales_eur: number;
  refunds_eur: number;
  failed_payments: number;
  share_delivered_later: number;
  avg_days_to_delivery: number;
  visa_payments?: number;
  loaded_at: string;
}
/** Weekly totals of one merchant, oldest first, from portfolio_trend. */
export interface TrendRow {
  merchant_id: string;
  sales_30: number[];
  online_sales_30: number[];
  online_count_30: number[];
  late_sales_30: number[];
  late_days_30: number[];
  refunds_30: number[];
}
export interface DisputeRow {
  id: string;
  merchant_id: string;
  ref: string;
  network: "visa" | "mastercard";
  type: "fraud_report" | "dispute";
  reason: DisputeReason;
  amount: number;
  payment_date: string;
  opened_on: string;
  reply_deadline: string;
  status: "open" | "ready_to_send" | "sent" | "accepted" | "closed";
  outcome: "won" | "lost" | null;
  sent_at: string | null;
  sent_by_name: string | null;
}
export interface EvidenceRow {
  id: string;
  merchant_id: string;
  dispute_id: string | null;
  ref: string;
  type: string;
  dated_on: string;
  text: string;
}
export type DecisionKind = "reserve" | "limit" | "payout_delay" | "dispute_reply" | "close_account" | "score_override";
export type DecisionStatus = "Draft" | "Submitted" | "Approved" | "Returned" | "Rejected";
/** While a proposal has one of these statuses, the AI draft attached to it cannot be changed. */
export const LOCKING_STATUSES: DecisionStatus[] = ["Submitted", "Approved", "Rejected"];
export type ProposalJson =
  | { type: "fixed"; amount: number }
  | { type: "rolling"; percentage: number; daysHeld: number }
  | { monthlySalesLimit: number }
  | { days: number }
  | { action: "close_account" }
  | { action: "reply" | "accept_loss"; disputeRef: string }
  | { band: Band; fromBand: Band };
export interface DecisionRow {
  id: string;
  merchant_id: string;
  dispute_id: string | null;
  ai_draft_id: string | null;
  rel: boolean;
  ref: string;
  kind: DecisionKind;
  proposal: ProposalJson;
  evidence_ids: string[];
  snapshot_date: string;
  snapshot: Record<string, unknown> | null;
  reason: string | null;
  maker_id: string;
  maker_name: string;
  checker_id: string | null;
  checker_name: string | null;
  status: DecisionStatus;
  review_reason: string | null;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
}
export type DraftKind = "decision_memo" | "merchant_notice" | "dispute_reply" | "score_explanation";
export interface AiDraftRow {
  id: string;
  merchant_id: string;
  dispute_id: string | null;
  kind: DraftKind;
  text: string;
  edited_text: string | null;
  cited_evidence_ids: string[];
  snapshot_date: string;
  snapshot: Record<string, unknown> | null;
  status: "pending" | "accepted" | "edited" | "rejected";
  source: "ai" | "template";
  created_by_name: string;
  created_at: string;
}
export interface AuditRow {
  id: number;
  at: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity: string;
  entity_id: string | null;
  merchant_id: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
}
