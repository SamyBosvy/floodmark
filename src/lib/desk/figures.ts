import { factsFromSnapshot, type FigureSources, type Thresholds } from "@/lib/risk";
import type { Locale } from "@/i18n";
import { eur, pct } from "@/lib/format";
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

/** A proposal in words for the AI, which would otherwise copy the stored code into the memo. */
export function proposalInWords(p: ProposalJson, locale: Locale): string {
  if ("type" in p) return p.type === "fixed" ? `a fixed reserve of ${eur(p.amount, locale)}` : `a rolling reserve of ${pct(p.percentage, locale, Number.isInteger(Math.round(p.percentage * 1e6) / 1e4) ? 0 : 1)} of sales, each part held for ${p.daysHeld} days`;
  if ("monthlySalesLimit" in p) return `a monthly sales limit of ${eur(p.monthlySalesLimit, locale)}`;
  if ("days" in p) return `a payout delay of ${p.days} days`;
  if ("band" in p) return `moving the score from band ${p.fromBand} to band ${p.band}`;
  if (p.action === "close_account") return "closing the account";
  return p.action === "reply" ? `replying to dispute ${p.disputeRef}` : `accepting the loss on dispute ${p.disputeRef}`;
}
