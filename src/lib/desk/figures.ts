import { factsFromSnapshot, type FigureSources, type Thresholds } from "@/lib/risk";
import type { ProposalJson } from "./types";

/**
 * What an AI draft's sources held on the day it was written: the figures stored with the draft, the text of the
 * evidence, and the proposal it describes. Used by the screens and by the server, so both refuse the same draft.
 */
export function draftSources(
  draft: { snapshot: unknown },
  evidence: ReadonlyArray<{ ref: string | null; text: string | null }>,
  thresholds: Thresholds,
  proposal?: ProposalJson | undefined,
): FigureSources {
  const facts = factsFromSnapshot(draft.snapshot as Record<string, unknown> | null, thresholds);
  if (proposal) {
    facts.set(
      "decisions.proposal",
      "type" in proposal
        ? proposal.type === "fixed"
          ? [{ kind: "eur", value: proposal.amount }]
          : [{ kind: "pct", value: proposal.percentage * 100 }, { kind: "days", value: proposal.daysHeld }]
        : "monthlySalesLimit" in proposal
          ? [{ kind: "eur", value: proposal.monthlySalesLimit }]
          : "days" in proposal
            ? [{ kind: "days", value: proposal.days }]
            : [],
    );
  }
  return { facts, evidence: new Map(evidence.map((e) => [e.ref ?? "", e.text ?? ""])) };
}
