import { STEP_EVENTS, caseState, needsLead, type CaseEvent, type CaseState, type StepEvent } from "@/lib/risk";
import type { AuditRow, DisputeRow } from "./types";

/**
 * What happens after a reply is sent has no table: each step is an entry in the append-only log. The dispute's own row
 * only changes when the case is over.
 */
export function stepsByDispute(audit: readonly AuditRow[]): Map<string, CaseEvent[]> {
  const out = new Map<string, CaseEvent[]>();
  for (const r of [...audit].filter((x) => x.action === "dispute.step").sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    const step = (r.after as { step?: unknown } | null)?.step;
    const event = STEP_EVENTS.find((x) => x === step);
    if (event && r.entity_id) out.set(r.entity_id, [...(out.get(r.entity_id) ?? []), { event, on: r.at }]);
  }
  return out;
}

export const stateOf = (d: DisputeRow, steps: ReadonlyMap<string, CaseEvent[]>): CaseState => caseState(d, steps.get(d.ref));

/** The entry for one step, or why it is refused. */
export function stepEntry(d: DisputeRow, state: CaseState, event: StepEvent, canLead: boolean): { refused: "invalid" | "forbidden" } | { action: string; entity: string; entityId: string; merchantId: string; after: { step: StepEvent } } {
  if (!state.next.includes(event)) return { refused: "invalid" };
  if (needsLead(state.route, event) && !canLead) return { refused: "forbidden" };
  return { action: "dispute.step", entity: "dispute", entityId: d.ref, merchantId: d.merchant_id, after: { step: event } };
}

/** How a step ends the case, if it does. */
export const endsWith = (event: StepEvent): "won" | "lost" | null => (event === "issuer_gave_in" || event === "ruled_won" ? "won" : event === "we_gave_in" || event === "ruled_lost" ? "lost" : null);
