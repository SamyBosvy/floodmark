import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { Route as DrillRoute } from "@/routes/_desk.drill";
import { openScreen } from "./desk-fixture";

// Reduced motion shows the final state at once.
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
const part = (name: string) => document.querySelector(`[data-part=${name}]`);

it("the dry side stays dry until the drill runs, then holds exactly what the reserve does not cover", async () => {
  openScreen(DrillRoute, "drill", {}, { merchant: "fjord" });
  expect(await screen.findByText("Reserve wall €12,000")).toBeInTheDocument();
  expect(part("pool")).toBeNull();
  fireEvent.click(screen.getByText("Run the drill"));
  expect(screen.getByText("High-water line €108,000")).toBeInTheDocument();
  expect(screen.getByText("Uncovered €96,000")).toBeInTheDocument();
  // Same scale on both sides: 12,000 of wall and 96,000 of pool make up the 108,000 of water.
  const height = (name: string) => Number(part(name)?.getAttribute("height"));
  expect(height("pool") / height("wall")).toBeCloseTo(8, 5);
});
