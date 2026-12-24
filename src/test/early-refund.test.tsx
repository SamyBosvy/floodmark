import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { DisputeRow } from "@/lib/desk/types";
import { Route } from "@/routes/_desk.monitor";
import { openScreen } from "./desk-fixture";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const dispute = (id: string, over: Partial<DisputeRow> = {}): DisputeRow => ({ id, merchant_id: "fjord", ref: `DP-${id}`, network: "visa", type: "dispute", reason: "duplicate", amount: 40, payment_date: "2026-11-20", opened_on: "2026-12-05", reply_deadline: "2026-12-25", status: "open", outcome: null, sent_at: null, sent_by_name: null, ...over });

it("prices this month's disputes, leaves out other months, and follows the rule and the fees", async () => {
  openScreen(Route, "monitor", { disputes: [dispute("1"), dispute("2", { network: "mastercard" }), dispute("3", { opened_on: "2026-11-05" }), dispute("4", { amount: 400 })] }, { view: "early" });
  // Up to 50 euros: 55 against 60 on Visa, 69 against 60 on Mastercard.
  expect(await screen.findByText("Refunding 2 disputes early costs €4 more than letting them come.")).toBeInTheDocument();
  expect(screen.getByText("3 disputes filed in December 2026")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Mastercard tool, €"), { target: { value: "10" } });
  expect(screen.getByText("Refunding 2 disputes early saves €15.")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Duplicate"));
  expect(screen.getAllByText("This rule refunds nothing.")).toHaveLength(2);
});
