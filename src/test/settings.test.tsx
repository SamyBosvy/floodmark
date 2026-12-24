import { fireEvent, screen } from "@testing-library/react";
import { toast } from "sonner";
import { expect, it, vi } from "vitest";

import { Route as SettingsRoute } from "@/routes/_desk.settings";
import { openScreen } from "./desk-fixture";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));
const change = { id: "c1", key: "nw_min_events", old_value: 3, new_value: 5, reason: "Cuts the noise.", maker_id: "helene", maker_name: "Hélène Marchetti", status: "Submitted" as const, created_at: "2026-12-21T17:10:00Z" };

it("a Risk Lead reviews a waiting threshold change, always with a reason", async () => {
  openScreen(SettingsRoute, "settings", { changes: [change] }, {}, "risk_lead");
  expect(await screen.findByText("Changes waiting for a second person")).toBeInTheDocument();
  expect(screen.getByText("Approve")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Review reason"), { target: { value: "Checked last quarter" } });
  fireEvent.click(screen.getByText("Approve"));
  await vi.waitFor(() => expect(toast.info).toHaveBeenCalledWith("Every check passed. The demo is read-only, so nothing was saved."));
});

it("an analyst sees the change but cannot review it", async () => {
  openScreen(SettingsRoute, "settings", { changes: [change] });
  expect(await screen.findByText(/3 → 5/)).toBeInTheDocument();
  expect(screen.queryByText("Approve")).toBeNull();
});
