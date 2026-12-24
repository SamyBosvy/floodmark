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
it("a fresh draft is not listed as old", async () => {
  openScreen(ExposureRoute, "exposure", { decisions: [draft(2)] });
  expect(await screen.findByText(/fjord: €96,000 uncovered in band D/)).toBeInTheDocument();
  expect(screen.queryByText(/rests on data/)).toBeNull();
});
