import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { Route as ProposeRoute } from "@/routes/_desk.propose";
import { openScreen } from "./desk-fixture";

it("the calculator starts from each merchant's own target and keeps nothing from the last one", async () => {
  const { go } = openScreen(ProposeRoute, "propose");
  const amount = () => (screen.getByLabelText("Reserve amount") as HTMLInputElement).value;
  const reason = () => screen.getByPlaceholderText(/your own words/i) as HTMLTextAreaElement;

  await screen.findByText("Reserve and limit calculator");

  await go({ merchant: "lumen" });
  expect(amount()).toBe("108000");
  fireEvent.change(reason(), { target: { value: "Written for Lumen only" } });
  fireEvent.change(screen.getByLabelText("Reserve amount"), { target: { value: "999" } });

  await go({ merchant: "fjord" });
  expect(amount()).toBe("54000");
  expect(reason().value).toBe("");

  await go({ merchant: "lumen", option: "fixed", amount: 216000 });
  expect(amount()).toBe("216000");
});

it("shows the reserve on the day that matters, not only once it is full", async () => {
  openScreen(ProposeRoute, "propose", {}, { merchant: "fjord", option: "rolling" });
  fireEvent.change(await screen.findByLabelText("Percentage of card sales"), { target: { value: "25" } });
  fireEvent.change(screen.getByLabelText("Days held"), { target: { value: "30" } });
  expect(screen.getByText("Once full")).toBeInTheDocument();
  expect(screen.getByText("Approval day").closest("tr")).toHaveTextContent("€12,000");
  // 12,000 held now, 30,000 once full on 21 January: 24 days in, 26,400.
  fireEvent.change(screen.getByLabelText(/Check a date/), { target: { value: "2027-01-15" } });
  expect(screen.getByText("€26,400")).toBeInTheDocument();
});

it("an empty amount cannot be saved as a reserve of zero", async () => {
  openScreen(ProposeRoute, "propose", {}, { merchant: "fjord" });
  const save = await screen.findByRole("button", { name: /save/i });
  fireEvent.change(screen.getByPlaceholderText(/your own words/i), { target: { value: "The merchant sells two months ahead." } });
  expect(save).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Reserve amount"), { target: { value: "" } });
  expect(save).toBeDisabled();
});
