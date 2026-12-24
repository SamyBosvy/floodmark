import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sandbox } from "@/lib/desk/sandbox";
import { Route } from "@/routes/_desk.attack";
import { openScreen } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("the card-testing page", () => {
  it("opens on an attack that the obvious limit misses, then stops it", async () => {
    openScreen(Route, "attack", {}, { m: "fjord" });
    expect(await screen.findByText("The attack gets through")).toBeTruthy();
    expect(screen.getByText(/no address, card or bank stands out/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Robot check" }));
    expect(await screen.findByText("The limits slow the attack down")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("One address"));
    expect(await screen.findByText("The limits stop the attack")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All off" }));
    expect(await screen.findByText(/No limit is on/)).toBeTruthy();
  });
  it("reads a shared link, and ignores numbers out of range", async () => {
    openScreen(Route, "attack", {}, { m: "fjord", a: "guess", n: 500, h: 12, l: "0-999-x-0" });
    expect(await screen.findByText(/At most 15 tries a day/)).toBeTruthy();
    expect((screen.getByLabelText("Guessing card details") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("switch", { name: "Declines per bank" }).getAttribute("aria-checked")).toBe("false");
  });
  it("keeps the result as a note on the merchant", async () => {
    openScreen(Route, "attack", {}, { m: "fjord" });
    fireEvent.click(await screen.findByRole("button", { name: "Save as a note" }));
    await waitFor(() => expect(sandbox.get().audit[0]).toMatchObject({ action: "note.added", merchant_id: "fjord" }));
    expect(JSON.stringify(sandbox.get().audit[0])).toContain("Many addresses, 2,000 tries over 3 h. Limits: Tries per address 5.");
  });
});
