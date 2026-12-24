import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configure, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { Route as DrillRoute } from "@/routes/_desk.drill";
import { FjordDrill } from "@/components/desk/FjordDrill";
import { I18nProvider } from "@/i18n";
import { portfolioQuery } from "@/lib/desk/queries";
import { DEMO_WORKSPACE_ID } from "@/lib/desk/types";
import { openScreen, portfolio } from "./desk-fixture";

// The printed page repeats the words of the screen; these tests read the screen.
configure({ defaultIgnore: "script, style, [data-paper] *" });

// Reduced motion shows the final state at once.
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
const part = (name: string) => [...document.querySelectorAll(`[data-part=${name}]`)].find((x) => !x.closest("[data-paper]")) ?? null;

it("the dry side stays dry until the drill runs, then holds exactly what the reserve does not cover", async () => {
  openScreen(DrillRoute, "drill", {}, { merchant: "fjord" });
  expect(await screen.findByText("Reserve wall €12,000")).toBeInTheDocument();
  expect(part("pool")).toBeNull();
  fireEvent.click(screen.getByText("Run the drill"));
  expect(screen.getAllByText("High-water line €108,000")[0]).toBeInTheDocument();
  expect(screen.getAllByText("Uncovered €96,000")[0]).toBeInTheDocument();
  // Same scale on both sides: 12,000 of wall and 96,000 of pool make up the 108,000 of water.
  const height = (name: string) => Number(part(name)?.getAttribute("height"));
  expect(height("pool") / height("wall")).toBeCloseTo(8, 5);
});

it("the sign-in page runs Fjord's drill by itself, and the slider changes who pays", () => {
  const qc = new QueryClient();
  const p = portfolio();
  p.active.forEach((v) => (v.m.story = v.m.id));
  qc.setQueryData(portfolioQuery(DEMO_WORKSPACE_ID).queryKey, p);
  render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <FjordDrill />
      </I18nProvider>
    </QueryClientProvider>,
  );
  expect(screen.getByText("Northwind would pay €96,000.")).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
  expect(screen.getByText("The reserve covers it. Northwind would pay nothing.")).toBeInTheDocument();
});

it("numbers each decision on the wall, and compares the picture without and with it", async () => {
  openScreen(DrillRoute, "drill", {}, { merchant: "fjord" });
  fireEvent.click(await screen.findByText("Run the drill"));
  expect(document.querySelectorAll("[data-part=mark]").length).toBeGreaterThanOrEqual(2);
  // Band D's target, 54,000, is compared first; the full reserve on request.
  expect(screen.getByText("Without a decision").parentElement).toHaveTextContent("€96,000");
  expect(screen.getByRole("button", { name: /Band target/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByText("Uncovered €54,000")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /Full reserve/ }));
  expect(screen.queryByText("Uncovered €54,000")).toBeNull();
});

it("a whole sector can fail in one run", async () => {
  openScreen(DrillRoute, "drill", {}, { group: "sector:travel" });
  fireEvent.click(await screen.findByText("Run the drill"));
  // 108,000 and 216,000 of exposure, against 12,000 and 30,000 of reserve.
  expect(screen.getByText("High-water line €324,000")).toBeInTheDocument();
  expect(screen.getByText("Uncovered €282,000")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "lumen" })).toBeInTheDocument();
});

it("a scenario of one's own comes from the link, and is named in the share sheet", async () => {
  openScreen(DrillRoute, "drill", {}, { merchant: "fjord", scenario: "custom", with: "20_0_15_0" });
  fireEvent.click(await screen.findByText("Run the drill"));
  // 4,800 a day x 60% x 60 days.
  expect(screen.getAllByText("High-water line €172,800")[0]).toBeInTheDocument();
  expect(screen.getByText("Online sales +20% · deliveries 15 days later.")).toBeInTheDocument();
  const paper = document.querySelector("[data-paper]");
  expect(paper).toHaveTextContent("Insolvency drill: fjord");
  expect(paper).toHaveTextContent("Your own scenario. Online sales +20% · deliveries 15 days later.");
  expect(screen.getByText("Save as an image")).toBeInTheDocument();
});

it("puts two scenarios side by side and says which one is worse", async () => {
  openScreen(DrillRoute, "drill", {}, { merchant: "fjord", compare: "fails_today.deliveries_stop" });
  // 30 more days on 2,400 a day.
  expect(await screen.findByText("“Deliveries stop for 30 days” leaves €72,000 more uncovered than “Merchant fails today”.")).toBeInTheDocument();
  expect(screen.getAllByRole("row")).toHaveLength(6);
});
