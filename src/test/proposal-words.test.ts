import { describe, expect, it } from "vitest";
import { proposalInWords } from "@/lib/desk/figures";
import type { ProposalJson } from "@/lib/desk/types";

describe("a proposal in words, as the AI receives it", () => {
  const cases: [ProposalJson, string][] = [
    [{ type: "fixed", amount: 54000 }, "a fixed reserve of €54,000"],
    [{ type: "rolling", percentage: 0.25, daysHeld: 30 }, "a rolling reserve of 25% of sales, each part held for 30 days"],
    [{ type: "rolling", percentage: 0.125, daysHeld: 90 }, "a rolling reserve of 12.5% of sales, each part held for 90 days"],
    [{ type: "rolling", percentage: 0.07, daysHeld: 90 }, "a rolling reserve of 7% of sales, each part held for 90 days"],
    [{ monthlySalesLimit: 80000 }, "a monthly sales limit of €80,000"],
    [{ days: 7 }, "a payout delay of 7 days"],
    [{ band: "C", fromBand: "D" }, "moving the score from band D to band C"],
    [{ action: "close_account" }, "closing the account"],
    [{ action: "reply", disputeRef: "DP-0001" }, "replying to dispute DP-0001"],
    [{ action: "accept_loss", disputeRef: "DP-0001" }, "accepting the loss on dispute DP-0001"],
  ];
  it.each(cases)("%j", (p, words) => {
    expect(proposalInWords(p, "en")).toBe(words);
  });
});
