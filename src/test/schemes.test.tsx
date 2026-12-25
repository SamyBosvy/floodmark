import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { sandbox } from "@/lib/desk/sandbox";
import { Route } from "@/routes/_desk.monitor";
import { openScreen } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

it("shows both schemes, adds the fines up, and marks what is only reported", async () => {
  openScreen(Route, "monitor", {}, { view: "schemes" });
  expect(await screen.findByText("Northwind in Visa's eyes")).toBeTruthy();
  expect(screen.getByText(/€17,000 after 6 months, €5,000 of it in the last one/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Chargebacks a month"), { target: { value: "500" } });
  // 0 + 1,000 + 2,000 + three months of 10,000 and 200 chargebacks at 5.
  expect(screen.getByText(/€36,000 after 6 months, €11,000/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Chargebacks a month"), { target: { value: "99" } });
  expect(screen.getByText("Below 100 chargebacks a month there is no fine.")).toBeTruthy();
  expect(screen.getAllByText(/^Reported from/).length).toBe(5);
});
