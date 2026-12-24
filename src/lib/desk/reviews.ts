import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Portfolio } from "./portfolio";
import { auditQuery, decisionsQuery, portfolioTrendQuery } from "./queries";
import { planReviews, type Review } from "./review-plan";

export { needsReview, type Review } from "./review-plan";

/** Every active merchant's next review, soonest first. Null until loaded. */
export function useReviews(p: Portfolio): Review[] | null {
  const { data: decisions } = useQuery(decisionsQuery(p.workspaceId));
  const { data: audit } = useQuery(auditQuery(p.workspaceId));
  const { data: trends } = useQuery(portfolioTrendQuery(p.workspaceId));
  return useMemo(() => (decisions && audit && trends !== undefined ? planReviews(p, decisions, audit, trends) : null), [p, decisions, audit, trends]);
}
