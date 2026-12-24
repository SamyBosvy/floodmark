import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, type AnyRoute } from "@tanstack/react-router";
import { act, render } from "@testing-library/react";

import { I18nProvider } from "@/i18n";
import { buildPortfolio, type PortfolioRaw } from "@/lib/desk/portfolio";
import { auditQuery, decisionsQuery, disputesQuery, draftsQuery, evidenceQuery, portfolioQuery, portfolioTrendQuery, settingChangesQuery } from "@/lib/desk/queries";
import { DeskProvider, demoDesk } from "@/lib/desk/session";
import type { AiDraftRow, DecisionRow, DisputeRow, EvidenceRow, SettingChangeRow, TrendRow } from "@/lib/desk/types";
import "@/routeTree.gen";

const desk = demoDesk("risk_analyst");

/** Two merchants with the same sales. At 60% delivered later and 45 days ahead, 4,000 a day is 108,000 of exposure. */
export function portfolio() {
  const merchant = (id: string) => ({ id, workspace_id: desk.workspaceId, name: id, legal_form: "company", sector: "travel", mcc: "4722", country: "IE", onboarded_on: "2026-01-01", kyc_tier: "High", health_score: 80, status: "active", failed_on: null, negative_balance: 0, negative_days_90: 0, story: null });
  const metrics = (id: string, daily: number) => ({ merchant_id: id, online_sales_30: daily * 30, online_count_30: 100, share_later: 0.6, days_to_delivery: 45, sales_30: daily * 30, card_sales_30: daily * 30, card_sales_90: daily * 90, refunds_30: 0, card_refunds_30: 0, dispute_value_90: 0, disputes_won: 0, disputes_lost: 0, disputes_12m: 0, online_count_12m: 0, online_count_mtd: 0, online_sales_mtd: 0, visa_online_mtd: 0, mc_payments_last_month: 0, visa_fraud_mtd: 0, visa_disputes_mtd: 0, mc_chargebacks_mtd: 0, fraud_value_mtd: 0, card_count_last_month: 0, failed_peak: 0, failed_avg_30: 0, last_loaded_at: "2026-12-22T05:10:00Z" });
  const score = (id: string) => ({ id: `s-${id}`, merchant_id: id, scored_on: "2026-12-21", points: {}, total: 100, band: "D", override_band: null, override_reason: null });
  const reserve = (id: string, balance: number) => ({ id: `r-${id}`, merchant_id: id, type: "fixed", percentage: 0, days_held: 0, balance, payout_delay_days: 0, monthly_sales_limit: null });
  return buildPortfolio({
    workspaceId: desk.workspaceId,
    today: "2026-12-22",
    merchants: [merchant("fjord"), merchant("lumen")],
    metrics: [metrics("fjord", 4000), metrics("lumen", 8000)],
    reserves: [reserve("fjord", 12000), reserve("lumen", 30000)],
    scores: [score("fjord"), score("lumen")],
    settings: [],
  } as unknown as PortfolioRaw);
}

/** Opens one desk screen as a demo visitor, with fixed data and no network. */
export function openScreen(route: AnyRoute, path: string, data: { decisions?: DecisionRow[]; evidence?: EvidenceRow[]; trend?: TrendRow[]; disputes?: DisputeRow[]; drafts?: AiDraftRow[]; changes?: SettingChangeRow[] } = {}, search: Record<string, unknown> = {}, role: Parameters<typeof demoDesk>[0] = "risk_analyst", pattern = path) {
  const qc = new QueryClient();
  const ws = desk.workspaceId;
  qc.setQueryData(portfolioQuery(ws).queryKey, portfolio());
  qc.setQueryData(decisionsQuery(ws).queryKey, data.decisions ?? []);
  qc.setQueryData(draftsQuery(ws).queryKey, data.drafts ?? []);
  qc.setQueryData(settingChangesQuery(ws).queryKey, data.changes ?? []);
  qc.setQueryData(disputesQuery(ws).queryKey, data.disputes ?? []);
  qc.setQueryData(portfolioTrendQuery(ws).queryKey, data.trend ?? null);
  qc.setQueryData(evidenceQuery(ws).queryKey, data.evidence ?? []);
  qc.setQueryData(auditQuery(ws).queryKey, []);

  const root = createRootRoute({ component: Outlet });
  const layout = createRoute({ getParentRoute: () => root, id: "_desk", component: Outlet });
  const page = createRoute({ getParentRoute: () => layout, path: pattern, component: route.options.component!, validateSearch: (s: Record<string, unknown>) => s });
  const query = new URLSearchParams(Object.entries(search).map(([k, v]) => [k, String(v)])).toString();
  const router = createRouter({ routeTree: root.addChildren([layout.addChildren([page])]), history: createMemoryHistory({ initialEntries: [`/${path}${query ? `?${query}` : ""}`] }) });
  render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <DeskProvider value={demoDesk(role)}>
          <RouterProvider router={router as never} />
        </DeskProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { qc, go: (next: Record<string, unknown>) => act(() => router.navigate({ to: `/${path}`, search: next } as never)) };
}
