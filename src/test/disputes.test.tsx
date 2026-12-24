import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { plain } from "@/components/desk/CommandSearch";
import { sandbox } from "@/lib/desk/sandbox";
import type { DisputeRow } from "@/lib/desk/types";
import { Route } from "@/routes/_desk.disputes";
import { openScreen } from "./desk-fixture";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/use-desktop", () => ({ useDesktop: () => true }));
beforeEach(() => {
  sandbox.reset();
  // jsdom has no layout, so it cannot scroll.
  Element.prototype.scrollIntoView = vi.fn();
});

let n = 0;
const dispute = (over: Partial<DisputeRow>): DisputeRow => ({ id: `d${++n}`, merchant_id: "fjord", ref: `DP-${n}`, network: "visa", type: "dispute", reason: "duplicate", amount: 100, payment_date: "2026-11-01", opened_on: "2026-12-01", reply_deadline: "2026-12-30", status: "open", outcome: null, sent_at: null, sent_by_name: null, ...over });
const all = [
  dispute({ ref: "DP-0001", reply_deadline: "2026-12-24" }),
  dispute({ ref: "DP-0002", amount: 900, merchant_id: "lumen", network: "mastercard" }),
  dispute({ ref: "DP-0003", amount: 20 }),
  dispute({ ref: "DP-0004", amount: 18 }),
  // Half of the decided ones were won, so a reply is worth it above 30.
  dispute({ ref: "DP-0005", status: "closed", outcome: "won" }),
  dispute({ ref: "DP-0006", status: "closed", outcome: "lost" }),
];
const queue = async () => {
  await screen.findByText("Queue");
  return [...document.querySelectorAll("[data-row]")].map((x) => x.textContent!.match(/DP-\d+/)![0]);
};

it("filters by merchant, network and evidence, and sorts by value", async () => {
  const { go } = openScreen(Route, "disputes", { disputes: all }, {}, "disputes_specialist");
  expect(await queue()).toEqual(["DP-0001", "DP-0002", "DP-0003", "DP-0004"]);
  await go({ sort: "amount" });
  expect(await queue()).toEqual(["DP-0002", "DP-0001", "DP-0003", "DP-0004"]);
  await go({ q: "LUMEN" });
  expect(await queue()).toEqual(["DP-0002"]);
  await go({ network: "visa", q: "0003" });
  expect(await queue()).toEqual(["DP-0003"]);
  await go({ evidence: "complete" });
  expect(document.querySelectorAll("[data-row]")).toHaveLength(0);
});

it("offers the losses not worth a reply together, and proposes the ones left ticked", async () => {
  openScreen(Route, "disputes", { disputes: all }, {}, "disputes_specialist");
  fireEvent.click(await screen.findByText("Handle them together"));
  const table = (await screen.findByText("Losses not worth a reply")).closest("section")!;
  expect(within(table).getByText("2 selected")).toBeInTheDocument();
  fireEvent.click(within(table).getByLabelText("Include DP-0004"));
  fireEvent.change(within(table).getByRole("textbox"), { target: { value: "Costs more than it recovers" } });
  fireEvent.click(within(table).getByText("Propose accepting 1 loss"));
  await vi.waitFor(() => expect([...sandbox.get().decisions.values()].map((d) => [d.status, d.proposal])).toEqual([["Submitted", { action: "accept_loss", disputeRef: "DP-0003" }]]));
});

it("J and K move through the queue, but not while typing", async () => {
  openScreen(Route, "disputes", { disputes: all }, {}, "disputes_specialist");
  await screen.findByText("Dispute DP-0001");
  fireEvent.keyDown(document.body, { key: "j" });
  expect(await screen.findByText("Dispute DP-0002")).toBeInTheDocument();
  fireEvent.keyDown(screen.getByLabelText("Search by merchant or reference"), { key: "j" });
  fireEvent.keyDown(document.body, { key: "k" });
  expect(await screen.findByText("Dispute DP-0001")).toBeInTheDocument();
});

it("search ignores accents and capitals", () => expect(plain("Solène MOREAU")).toBe("solene moreau"));

it("shows the scheme's code and its limit next to Northwind's own date, and finds a dispute by code", async () => {
  const { go } = openScreen(Route, "disputes", { disputes: all }, {}, "disputes_specialist");
  // Opened on 1 December: Visa takes a reply for 30 days, Mastercard for 45.
  expect(await screen.findByText("Visa accepts a reply until 31 Dec 2026")).toBeInTheDocument();
  await go({ q: "4834" });
  expect(await queue()).toEqual(["DP-0002"]);
  expect(await screen.findByText("Mastercard accepts a reply until 15 Jan 2027")).toBeInTheDocument();
});

it("follows a sent reply to its end, with the costly choices kept for a lead", async () => {
  const sent = [dispute({ ref: "DP-0100", status: "sent", reason: "fraud", sent_at: "2026-12-10T09:00:00Z" })];
  openScreen(Route, "disputes", { disputes: sent }, { show: "waiting" }, "disputes_specialist");
  expect(await screen.findByText(/until 9 Jan 2027/)).toBeInTheDocument();
  const note = () => screen.getByLabelText(/What happened, in a sentence/);
  expect(screen.getByRole("button", { name: "Issuer pushed back" })).toBeDisabled();
  fireEvent.change(note(), { target: { value: "Issuer says the device never matched" } });
  fireEvent.click(screen.getByRole("button", { name: "Issuer pushed back" }));
  await vi.waitFor(() => expect(sandbox.get().audit[0]).toMatchObject({ action: "dispute.step", entity_id: "DP-0100", after: { step: "issuer_pushed_back" } }));
  // Visa fraud leaves one move, arbitration, and it costs money: the specialist cannot take it.
  fireEvent.click(screen.getByRole("button", { name: "To work" }));
  expect(await screen.findByText("The issuer pushed back. What does Northwind do?")).toBeInTheDocument();
  fireEvent.change(note(), { target: { value: "Not worth the scheme's fees" } });
  expect(screen.getByRole("button", { name: "Accept the loss" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Arbitration filed" })).toBeDisabled();
});

it("checks two earlier payments against Visa's rule and files them", async () => {
  openScreen(Route, "disputes", { disputes: [dispute({ ref: "DP-0200", reason: "fraud", amount: 80 })] }, {}, "disputes_specialist");
  fireEvent.click(await screen.findByText("Check it"));
  expect(screen.getByText("The two earlier payments must date from 1 Dec 2025 to 2 Aug 2026.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "File it as evidence" })).toBeDisabled();
  fireEvent.click(screen.getByText("Fill in an example"));
  expect(screen.getByText("This meets the rule.")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Customer account or login"));
  expect(screen.getByText("One match is not enough.")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("IP address"));
  fireEvent.click(screen.getByRole("button", { name: "File it as evidence" }));
  expect(await screen.findByText(/the loss should move back to the issuer: up to €80/)).toBeInTheDocument();
  expect(screen.queryByText("Check it")).toBeNull();
});
