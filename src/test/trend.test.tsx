import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { generate, metricsAt } from "../../scripts/seed/generate";
import { TrendChart } from "@/components/desk/TrendChart";
import { I18nProvider } from "@/i18n";
import { sumTrends, weekChange, trendDates, trendPoints, trendRatio, windowsFromDays, type TrendDay } from "@/lib/risk";
import { addDays } from "@/lib/format";

const TODAY = "2026-12-22";
const day = (n: number, x: Partial<TrendDay> = {}): TrendDay => ({ day: addDays(TODAY, -n), channel: "online", payment_count: 10, sales_eur: 4000, refunds_eur: 0, share_delivered_later: 0.6, avg_days_to_delivery: 45, ...x });
const fixed = { winRate: 0, negativeBalance: 0, band: "D" as const };

describe("weekly trend", () => {
  it("covers 40 weekly dates and ends today", () => {
    const d = trendDates(TODAY);
    expect(d).toHaveLength(40);
    expect(d.at(-1)).toBe(TODAY);
    expect(d.at(-2)).toBe("2026-12-15");
  });
  it("reads the exposure with the desk's own formula: 4,000 a day × 60% × 45 days", () => {
    const points = trendPoints(windowsFromDays(Array.from({ length: 330 }, (_, i) => day(i + 1)), TODAY), [], fixed);
    expect(points.at(-1)?.exposure).toBeCloseTo(108000, 6);
    expect(points[0]?.exposure).toBeCloseTo(108000, 6);
    expect(points.at(-1)?.sales).toBeCloseTo(120000, 6);
  });
  it("counts a dispute only on the dates that follow it, and fraud reports in the ratio but not the money", () => {
    const rows = Array.from({ length: 330 }, (_, i) => day(i + 1));
    const points = trendPoints(windowsFromDays(rows, TODAY), [
      { opened_on: addDays(TODAY, -10), type: "dispute", amount: 500 },
      { opened_on: addDays(TODAY, -10), type: "fraud_report", amount: 900 },
    ], fixed);
    expect(points.at(-1)?.exposure).toBeCloseTo(108500, 6);
    expect(trendRatio(points.at(-1)!)).toBeCloseTo(2 / 300, 9);
    expect(points.at(-3)?.disputes).toBe(0); // 14 days ago: not opened yet
  });
  it("ends on the figure the desk shows today, for a merchant of the demo", () => {
    const seed = generate(TODAY);
    const m = seed.merchants.findIndex((x) => x.key === "fjord");
    const now = metricsAt(m, seed.daily, seed.disputes, 0);
    const w = windowsFromDays(seed.daily.filter((r) => r.merchant === m).map((r) => ({ day: addDays(TODAY, r.off), channel: r.channel, payment_count: r.count, sales_eur: r.sales, refunds_eur: r.refunds, share_delivered_later: r.shareLater, avg_days_to_delivery: r.days })), TODAY).at(-1)!;
    expect(w.onlineSales30).toBeCloseTo(now.onlineSales30, 2);
    expect(w.refunds30).toBeCloseTo(now.refunds30, 2);
  });
  it("names what moved since last week, the largest move first in either direction", () => {
    const at = (a: number, b: number) => [a, b].map((exposure, i) => ({ date: trendDates(TODAY, 2)[i]!, sales: 0, exposure, disputes: 0, onlineCount: 0 }));
    expect(weekChange(new Map([["a", at(100, 130)], ["b", at(500, 420)], ["c", at(50, 50)]]))).toEqual({ before: 650, change: -50, movers: [{ id: "b", change: -80 }, { id: "a", change: 30 }] });
  });
  it("adds merchants up date by date", () => {
    const one = trendPoints(windowsFromDays([day(1)], TODAY), [], fixed);
    expect(sumTrends([one, one]).at(-1)?.sales).toBe(8000);
    expect(sumTrends([])).toEqual([]);
  });
});

it("the chart shows today's figure, and another week's on request", () => {
  render(
    <I18nProvider>
      <TrendChart title="Sales" points={[{ date: "2026-12-15", value: 10 }, { date: "2026-12-22", value: 20 }]} format={(v) => `€${v}`} />
    </I18nProvider>,
  );
  expect(screen.getByText("€20")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("slider", { name: "Sales" }), { target: { value: "0" } });
  expect(screen.getByText("€10")).toBeInTheDocument();
  expect(screen.getAllByText("15 Dec 2026").length).toBeGreaterThan(1);
});
