import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { addDays } from "@/lib/format";
import type { DecisionRow } from "@/lib/desk/types";
import { Route as ExposureRoute } from "@/routes/_desk.exposure";
import { openScreen } from "./desk-fixture";

const draft = (age: number) => ({ id: "d1", ref: "DEC-0016", merchant_id: "fjord", kind: "reserve", proposal: { type: "fixed", amount: 43200 }, evidence_ids: [], status: "Draft", snapshot_date: addDays("2026-12-22", -age), created_at: "2026-12-11T10:00:00Z" }) as unknown as DecisionRow;

it("a draft on old data needs a decision today, and leads to its update", async () => {
  openScreen(ExposureRoute, "exposure", { decisions: [draft(11)] });
  const item = await screen.findByText(/€96,000 uncovered, and DEC-0016 rests on data that is 11 days old/);
  expect(item.closest("li")).toHaveTextContent("Update the draft");
  expect(screen.queryByText(/fjord: €96,000 uncovered in band D/)).toBeNull();
});
it("says what changed since last week when the weekly totals are there", async () => {
  const week = (id: string, before: number, now: number) => ({ merchant_id: id, sales_30: [before * 30, now * 30], online_sales_30: [before * 30, now * 30], online_count_30: [100, 100], late_sales_30: [before * 18, now * 18], late_days_30: [before * 18 * 45, now * 18 * 45], refunds_30: [0, 0] });
  openScreen(ExposureRoute, "exposure", { trend: [week("fjord", 3000, 4000), week("lumen", 8000, 8000)] });
  // 1,000 more a day × 60% × 45 days, on 297,000 the week before.
  expect(await screen.findByText("Exposure is up €27,000 (9.1%) on last week.")).toBeInTheDocument();
  expect(screen.getByText("+€27,000")).toBeInTheDocument();
});
it("splits the uncovered money by sector and band", async () => {
  openScreen(ExposureRoute, "exposure");
  expect(await screen.findByText("Uncovered by sector")).toBeInTheDocument();
  expect(screen.getAllByText("€282,000").length).toBeGreaterThanOrEqual(3); // total, travel, band D
});
it("a fresh draft is not listed as old", async () => {
  openScreen(ExposureRoute, "exposure", { decisions: [draft(2)] });
  expect(await screen.findByText(/fjord: €96,000 uncovered in band D/)).toBeInTheDocument();
  expect(screen.queryByText(/rests on data/)).toBeNull();
});
