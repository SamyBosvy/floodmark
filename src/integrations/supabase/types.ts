export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      ai_drafts: {
        Row: {
          cited_evidence_ids: string[]
          created_at: string
          created_by: string | null
          created_by_name: string
          dispute_id: string | null
          edited_text: string | null
          id: string
          kind: string
          merchant_id: string
          rel: boolean
          snapshot: Json | null
          snapshot_date: string
          source: string
          status: string
          text: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          cited_evidence_ids?: string[]
          created_at?: string
          created_by?: string | null
          created_by_name: string
          dispute_id?: string | null
          edited_text?: string | null
          id?: string
          kind: string
          merchant_id: string
          rel?: boolean
          snapshot?: Json | null
          snapshot_date: string
          source?: string
          status?: string
          text: string
          workspace_id: string
        }
        Update: {
          cited_evidence_ids?: string[]
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          dispute_id?: string | null
          edited_text?: string | null
          id?: string
          kind?: string
          merchant_id?: string
          rel?: boolean
          snapshot?: Json | null
          snapshot_date?: string
          source?: string
          status?: string
          text?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_drafts_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      allowed_emails: {
        Row: {
          created_at: string
          email: string
          invite_token: string
          invited_by: string | null
          registered_at: string | null
          revoked_at: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          invite_token?: string
          invited_by?: string | null
          registered_at?: string | null
          revoked_at?: string | null
          role: Database["public"]["Enums"]["app_role"]
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          invite_token?: string
          invited_by?: string | null
          registered_at?: string | null
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string | null
        }
        Relationships: []
      }
      audit_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string
          actor_role: string
          after: Json | null
          at: string
          before: Json | null
          entity: string
          entity_id: string | null
          id: number
          merchant_id: string | null
          reason: string | null
          rel: boolean
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_name: string
          actor_role: string
          after?: Json | null
          at?: string
          before?: Json | null
          entity: string
          entity_id?: string | null
          id?: never
          merchant_id?: string | null
          reason?: string | null
          rel?: boolean
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string
          actor_role?: string
          after?: Json | null
          at?: string
          before?: Json | null
          entity?: string
          entity_id?: string | null
          id?: never
          merchant_id?: string | null
          reason?: string | null
          rel?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_totals: {
        Row: {
          avg_days_to_delivery: number
          channel: string
          day: string
          failed_payments: number
          id: number
          loaded_at: string
          merchant_id: string
          payment_count: number
          refunds_eur: number
          sales_eur: number
          share_delivered_later: number
          visa_payments: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          avg_days_to_delivery?: number
          channel: string
          day: string
          failed_payments?: number
          id?: never
          loaded_at: string
          merchant_id: string
          payment_count: number
          refunds_eur?: number
          sales_eur: number
          share_delivered_later?: number
          visa_payments?: number
          workspace_id: string
        }
        Update: {
          avg_days_to_delivery?: number
          channel?: string
          day?: string
          failed_payments?: number
          id?: never
          loaded_at?: string
          merchant_id?: string
          payment_count?: number
          refunds_eur?: number
          sales_eur?: number
          share_delivered_later?: number
          visa_payments?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_totals_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_totals_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_totals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      decisions: {
        Row: {
          ai_draft_id: string | null
          checker_id: string | null
          checker_name: string | null
          created_at: string
          decided_at: string | null
          dispute_id: string | null
          evidence_ids: string[]
          id: string
          kind: string
          maker_id: string
          maker_name: string
          merchant_id: string
          proposal: NonNullable<Json>
          reason: string | null
          ref: string
          rel: boolean
          review_reason: string | null
          snapshot: Json | null
          snapshot_date: string
          status: string
          submitted_at: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          ai_draft_id?: string | null
          checker_id?: string | null
          checker_name?: string | null
          created_at?: string
          decided_at?: string | null
          dispute_id?: string | null
          evidence_ids?: string[]
          id?: string
          kind: string
          maker_id: string
          maker_name: string
          merchant_id: string
          proposal: NonNullable<Json>
          reason?: string | null
          ref: string
          rel?: boolean
          review_reason?: string | null
          snapshot?: Json | null
          snapshot_date: string
          status?: string
          submitted_at?: string | null
          workspace_id: string
        }
        Update: {
          ai_draft_id?: string | null
          checker_id?: string | null
          checker_name?: string | null
          created_at?: string
          decided_at?: string | null
          dispute_id?: string | null
          evidence_ids?: string[]
          id?: string
          kind?: string
          maker_id?: string
          maker_name?: string
          merchant_id?: string
          proposal?: NonNullable<Json>
          reason?: string | null
          ref?: string
          rel?: boolean
          review_reason?: string | null
          snapshot?: Json | null
          snapshot_date?: string
          status?: string
          submitted_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "decisions_ai_draft_id_fkey"
            columns: ["ai_draft_id"]
            isOneToOne: false
            referencedRelation: "ai_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_ai_draft_id_fkey"
            columns: ["ai_draft_id"]
            isOneToOne: false
            referencedRelation: "v_ai_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      disputes: {
        Row: {
          amount: number
          id: string
          merchant_id: string
          network: string
          opened_on: string
          outcome: string | null
          payment_date: string
          reason: string
          ref: string
          rel: boolean
          reply_deadline: string
          sent_at: string | null
          sent_by_name: string | null
          status: string
          type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id: string
          merchant_id: string
          network: string
          opened_on: string
          outcome?: string | null
          payment_date: string
          reason: string
          ref: string
          rel?: boolean
          reply_deadline: string
          sent_at?: string | null
          sent_by_name?: string | null
          status?: string
          type: string
          workspace_id: string
        }
        Update: {
          amount?: number
          id?: string
          merchant_id?: string
          network?: string
          opened_on?: string
          outcome?: string | null
          payment_date?: string
          reason?: string
          ref?: string
          rel?: boolean
          reply_deadline?: string
          sent_at?: string | null
          sent_by_name?: string | null
          status?: string
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "disputes_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      evidence: {
        Row: {
          dated_on: string
          dispute_id: string | null
          id: string
          merchant_id: string
          ref: string
          rel: boolean
          text: string
          type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          dated_on: string
          dispute_id?: string | null
          id: string
          merchant_id: string
          ref: string
          rel?: boolean
          text: string
          type: string
          workspace_id: string
        }
        Update: {
          dated_on?: string
          dispute_id?: string | null
          id?: string
          merchant_id?: string
          ref?: string
          rel?: boolean
          text?: string
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      merchants: {
        Row: {
          country: string
          failed_on: string | null
          health_score: number
          id: string
          kyc_tier: string
          legal_form: string
          mcc: string
          name: string
          negative_balance: number
          negative_days_90: number
          onboarded_on: string
          rel: boolean
          sector: string
          status: string
          story: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          country: string
          failed_on?: string | null
          health_score: number
          id: string
          kyc_tier: string
          legal_form: string
          mcc: string
          name: string
          negative_balance?: number
          negative_days_90?: number
          onboarded_on: string
          rel?: boolean
          sector: string
          status?: string
          story?: string | null
          workspace_id: string
        }
        Update: {
          country?: string
          failed_on?: string | null
          health_score?: number
          id?: string
          kyc_tier?: string
          legal_form?: string
          mcc?: string
          name?: string
          negative_balance?: number
          negative_days_90?: number
          onboarded_on?: string
          rel?: boolean
          sector?: string
          status?: string
          story?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          locale: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          id: string
          locale?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          locale?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reserves: {
        Row: {
          balance: number
          build_days: number
          building_since: string | null
          days_held: number
          id: string
          merchant_id: string
          monthly_sales_limit: number | null
          payout_delay_days: number
          percentage: number
          target_balance: number | null
          type: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          build_days?: number
          building_since?: string | null
          days_held?: number
          id?: string
          merchant_id: string
          monthly_sales_limit?: number | null
          payout_delay_days?: number
          percentage?: number
          target_balance?: number | null
          type: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          balance?: number
          build_days?: number
          building_since?: string | null
          days_held?: number
          id?: string
          merchant_id?: string
          monthly_sales_limit?: number | null
          payout_delay_days?: number
          percentage?: number
          target_balance?: number | null
          type?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reserves_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: true
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reserves_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: true
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reserves_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      score_results: {
        Row: {
          band: string
          id: string
          merchant_id: string
          override_band: string | null
          override_reason: string | null
          points: NonNullable<Json>
          rel: boolean
          scored_on: string
          total: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          band: string
          id?: string
          merchant_id: string
          override_band?: string | null
          override_reason?: string | null
          points: NonNullable<Json>
          rel?: boolean
          scored_on: string
          total: number
          workspace_id: string
        }
        Update: {
          band?: string
          id?: string
          merchant_id?: string
          override_band?: string | null
          override_reason?: string | null
          points?: NonNullable<Json>
          rel?: boolean
          scored_on?: string
          total?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "score_results_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "score_results_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "score_results_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      setting_changes: {
        Row: {
          checker_id: string | null
          checker_name: string | null
          created_at: string
          decided_at: string | null
          id: string
          key: string
          maker_id: string
          maker_name: string
          new_value: number
          old_value: number
          reason: string
          rel: boolean
          review_reason: string | null
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          checker_id?: string | null
          checker_name?: string | null
          created_at?: string
          decided_at?: string | null
          id?: string
          key: string
          maker_id: string
          maker_name: string
          new_value: number
          old_value: number
          reason: string
          rel?: boolean
          review_reason?: string | null
          status?: string
          workspace_id: string
        }
        Update: {
          checker_id?: string | null
          checker_name?: string | null
          created_at?: string
          decided_at?: string | null
          id?: string
          key?: string
          maker_id?: string
          maker_name?: string
          new_value?: number
          old_value?: number
          reason?: string
          rel?: boolean
          review_reason?: string | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "setting_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setting_changes_workspace_id_key_fkey"
            columns: ["workspace_id", "key"]
            isOneToOne: false
            referencedRelation: "settings"
            referencedColumns: ["workspace_id", "key"]
          },
          {
            foreignKeyName: "setting_changes_workspace_id_key_fkey"
            columns: ["workspace_id", "key"]
            isOneToOne: false
            referencedRelation: "v_settings"
            referencedColumns: ["workspace_id", "key"]
          },
        ]
      }
      settings: {
        Row: {
          checked_on: string
          key: string
          kind: string
          rel: boolean
          source: string
          unit: string
          value: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          checked_on: string
          key: string
          kind: string
          rel?: boolean
          source: string
          unit: string
          value: number
          workspace_id: string
        }
        Update: {
          checked_on?: string
          key?: string
          kind?: string
          rel?: boolean
          source?: string
          unit?: string
          value?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      workspaces: {
        Row: {
          anchor_date: string
          id: string
          is_demo: boolean
          name: string
          retired_at: string | null
        }
        ComputedFields: never
        Insert: {
          anchor_date: string
          id: string
          is_demo?: boolean
          name: string
          retired_at?: string | null
        }
        Update: {
          anchor_date?: string
          id?: string
          is_demo?: boolean
          name?: string
          retired_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      v_ai_drafts: {
        Row: {
          cited_evidence_ids: string[] | null
          created_at: string | null
          created_by: string | null
          created_by_name: string | null
          dispute_id: string | null
          edited_text: string | null
          id: string | null
          kind: string | null
          merchant_id: string | null
          snapshot: Json | null
          snapshot_date: string | null
          source: string | null
          status: string | null
          text: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "ai_drafts_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_audit_events: {
        Row: {
          action: string | null
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          after: Json | null
          at: string | null
          before: Json | null
          entity: string | null
          entity_id: string | null
          id: number | null
          merchant_id: string | null
          reason: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_daily_totals: {
        Row: {
          avg_days_to_delivery: number | null
          channel: string | null
          day: string | null
          failed_payments: number | null
          id: number | null
          loaded_at: string | null
          merchant_id: string | null
          payment_count: number | null
          refunds_eur: number | null
          sales_eur: number | null
          share_delivered_later: number | null
          visa_payments: number | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "daily_totals_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_totals_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_totals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_decisions: {
        Row: {
          ai_draft_id: string | null
          checker_id: string | null
          checker_name: string | null
          created_at: string | null
          decided_at: string | null
          dispute_id: string | null
          evidence_ids: string[] | null
          id: string | null
          kind: string | null
          maker_id: string | null
          maker_name: string | null
          merchant_id: string | null
          proposal: Json | null
          reason: string | null
          ref: string | null
          rel: boolean | null
          review_reason: string | null
          snapshot: Json | null
          snapshot_date: string | null
          status: string | null
          submitted_at: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "decisions_ai_draft_id_fkey"
            columns: ["ai_draft_id"]
            isOneToOne: false
            referencedRelation: "ai_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_ai_draft_id_fkey"
            columns: ["ai_draft_id"]
            isOneToOne: false
            referencedRelation: "v_ai_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_disputes: {
        Row: {
          amount: number | null
          id: string | null
          merchant_id: string | null
          network: string | null
          opened_on: string | null
          outcome: string | null
          payment_date: string | null
          reason: string | null
          ref: string | null
          reply_deadline: string | null
          sent_at: string | null
          sent_by_name: string | null
          status: string | null
          type: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "disputes_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_evidence: {
        Row: {
          dated_on: string | null
          dispute_id: string | null
          id: string | null
          merchant_id: string | null
          ref: string | null
          text: string | null
          type: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "v_disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_merchants: {
        Row: {
          country: string | null
          failed_on: string | null
          health_score: number | null
          id: string | null
          kyc_tier: string | null
          legal_form: string | null
          mcc: string | null
          name: string | null
          negative_balance: number | null
          negative_days_90: number | null
          onboarded_on: string | null
          sector: string | null
          status: string | null
          story: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "merchants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_reserves: {
        Row: {
          balance: number | null
          days_held: number | null
          full_on: string | null
          id: string | null
          merchant_id: string | null
          monthly_sales_limit: number | null
          payout_delay_days: number | null
          percentage: number | null
          target_balance: number | null
          type: string | null
          updated_at: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          balance?: never
          days_held?: number | null
          full_on?: never
          id?: string | null
          merchant_id?: string | null
          monthly_sales_limit?: number | null
          payout_delay_days?: number | null
          percentage?: number | null
          target_balance?: number | null
          type?: string | null
          updated_at?: string | null
          workspace_id?: string | null
        }
        Update: {
          balance?: never
          days_held?: number | null
          full_on?: never
          id?: string | null
          merchant_id?: string | null
          monthly_sales_limit?: number | null
          payout_delay_days?: number | null
          percentage?: number | null
          target_balance?: number | null
          type?: string | null
          updated_at?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reserves_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: true
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reserves_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: true
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reserves_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_score_results: {
        Row: {
          band: string | null
          id: string | null
          merchant_id: string | null
          override_band: string | null
          override_reason: string | null
          points: Json | null
          scored_on: string | null
          total: number | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "score_results_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "score_results_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "v_merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "score_results_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      v_setting_changes: {
        Row: {
          checker_id: string | null
          checker_name: string | null
          created_at: string | null
          decided_at: string | null
          id: string | null
          key: string | null
          maker_id: string | null
          maker_name: string | null
          new_value: number | null
          old_value: number | null
          reason: string | null
          review_reason: string | null
          status: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "setting_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setting_changes_workspace_id_key_fkey"
            columns: ["workspace_id", "key"]
            isOneToOne: false
            referencedRelation: "settings"
            referencedColumns: ["workspace_id", "key"]
          },
          {
            foreignKeyName: "setting_changes_workspace_id_key_fkey"
            columns: ["workspace_id", "key"]
            isOneToOne: false
            referencedRelation: "v_settings"
            referencedColumns: ["workspace_id", "key"]
          },
        ]
      }
      v_settings: {
        Row: {
          checked_on: string | null
          key: string | null
          kind: string | null
          source: string | null
          unit: string | null
          value: number | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      commit_access: {
        Args: {
          p_action: string
          p_actor: string
          p_email: string
          p_role?: Database["public"]["Enums"]["app_role"]
        }
        Returns: undefined
      }
      commit_decision: {
        Args: {
          p_actor: string
          p_id: string
          p_values: Json
          p_workspace: string
        }
        Returns: Json
      }
      commit_dispute_sent: {
        Args: { p_actor: string; p_dispute: string; p_workspace: string }
        Returns: string
      }
      commit_evidence: {
        Args: {
          p_actor: string
          p_dispute: string
          p_shown_date: string
          p_stored_date: string
          p_text: string
          p_type: string
          p_workspace: string
        }
        Returns: string
      }
      commit_review: {
        Args: {
          p_actor: string
          p_decision: string
          p_reason: string
          p_reserve?: Json
          p_status: string
          p_workspace: string
        }
        Returns: string
      }
      commit_submit: {
        Args: {
          p_actor: string
          p_created_at: string
          p_decision: string
          p_snapshot_date: string
          p_workspace: string
        }
        Returns: string
      }
      demo_workspace_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_member: { Args: { _workspace_id: string }; Returns: boolean }
      log_event: {
        Args: {
          p_action: string
          p_actor: string
          p_after: Json
          p_before: Json
          p_entity: string
          p_entity_id: string
          p_merchant: string
          p_reason: string
          p_roles: Database["public"]["Enums"]["app_role"][]
          p_workspace: string
        }
        Returns: undefined
      }
      merchant_metrics: {
        Args: { p_ws: string }
        Returns: {
          card_count_last_month: number
          card_refunds_30: number
          card_sales_30: number
          card_sales_90: number
          days_to_delivery: number
          dispute_value_90: number
          disputes_12m: number
          disputes_30: number
          disputes_lost: number
          disputes_prior_60: number
          disputes_won: number
          failed_avg_30: number
          failed_peak: number
          failed_peak_day: string
          fraud_value_mtd: number
          last_day: string
          last_loaded_at: string
          mc_chargebacks_mtd: number
          mc_payments_last_month: number
          merchant_id: string
          online_count_12m: number
          online_count_30: number
          online_count_mtd: number
          online_count_prior_60: number
          online_sales_30: number
          online_sales_mtd: number
          open_disputes: number
          refunds_30: number
          sales_14: number
          sales_30: number
          sales_prior_30: number
          share_later: number
          visa_disputes_mtd: number
          visa_fraud_mtd: number
          visa_online_mtd: number
        }[]
      }
      portfolio_trend: {
        Args: { p_ws: string }
        Returns: {
          late_days_30: number[]
          late_sales_30: number[]
          merchant_id: string
          online_count_30: number[]
          online_sales_30: number[]
          refunds_30: number[]
          sales_30: number[]
        }[]
      }
      propose_setting: {
        Args: {
          p_actor: string
          p_key: string
          p_reason: string
          p_value: number
          p_workspace: string
        }
        Returns: undefined
      }
      q_band_vs_failed: {
        Args: { p_ws: string }
        Returns: {
          band: string
          failed: number
          failed_share: number
          merchants: number
        }[]
      }
      q_dispute_ratio_by_month: {
        Args: { p_ws: string }
        Returns: {
          disputes: number
          merchant: string
          month: string
          online_payments: number
          ratio: number
        }[]
      }
      q_largest_uncovered: {
        Args: { p_ws: string }
        Returns: {
          exposure_eur: number
          merchant: string
          reserve_eur: number
          uncovered_eur: number
        }[]
      }
      q_maker_equals_checker: {
        Args: { p_ws: string }
        Returns: {
          checker: string
          decision: string
          maker: string
          status: string
        }[]
      }
      q_win_rate_by_reason: {
        Args: { p_ws: string }
        Returns: {
          lost: number
          reason: string
          win_rate: number
          won: number
        }[]
      }
      readable_workspace_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      review_setting: {
        Args: {
          p_actor: string
          p_approve: boolean
          p_change: string
          p_reason: string
          p_workspace: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "owner"
        | "risk_analyst"
        | "risk_lead"
        | "disputes_specialist"
        | "viewer"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "owner",
        "risk_analyst",
        "risk_lead",
        "disputes_specialist",
        "viewer",
      ],
    },
  },
} as const
