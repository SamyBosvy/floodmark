import { expect, it } from "vitest";

import { fitsCalculator } from "@/lib/desk/memo";
import { plainText, rate, share } from "@/lib/format";

it("a percentage shows the decimals it needs and no more", () => {
  expect(share(0.1, "en")).toBe("10%");
  expect(share(0.125, "en")).toBe("12.5%");
  expect(share(0.07, "en")).toBe("7%");
});

it("small limits line up on two decimals, larger ones are never rounded away", () => {
  expect(rate(0.009, "en")).toBe("0.90%");
  expect(rate(0, "en")).toBe("0%");
  expect(rate(0.125, "en")).toBe("12.5%");
});

it("a search finds a name without its accents", () => expect(plainText("Solène MOREAU")).toBe("solene moreau"));

it("only a proposal with something to calculate opens the calculator", () => {
  expect(fitsCalculator({ type: "fixed", amount: 1 })).toBe(true);
  expect(fitsCalculator({ days: 7 })).toBe(true);
  expect(fitsCalculator({ action: "close_account" })).toBe(true);
  expect(fitsCalculator({ action: "reply", disputeRef: "DSP-1" })).toBe(false);
  expect(fitsCalculator({ band: "B", fromBand: "C" })).toBe(false);
});
