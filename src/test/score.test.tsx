import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { Route as ScoreRoute } from "@/routes/_desk.score";
import { openScreen } from "./desk-fixture";

it("puts every merchant on the scale by points, and names who is in a column", async () => {
  openScreen(ScoreRoute, "score");
  // Both merchants of the fixture score 100.
  fireEvent.click(await screen.findByRole("button", { name: "97 to 100 points: 2 merchants" }));
  expect(screen.getByRole("link", { name: "fjord" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "lumen" })).toBeInTheDocument();
  expect(screen.getAllByText(/Northwind assumption/)).toHaveLength(1);
});
