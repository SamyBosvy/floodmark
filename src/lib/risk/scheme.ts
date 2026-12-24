import type { DisputeReason } from "./types";

export type Network = "visa" | "mastercard";

/**
 * The scheme's own code for each of the desk's reasons. Visa names a condition per claim; Mastercard puts most
 * cardholder claims under one code.
 */
export const SCHEME_CODES: Record<Network, Record<DisputeReason, string>> = {
  visa: { fraud: "10.4", not_received: "13.1", not_as_described: "13.3", cancelled_subscription: "13.2", duplicate: "12.6" },
  mastercard: { fraud: "4837", not_received: "4853", not_as_described: "4853", cancelled_subscription: "4853", duplicate: "4834" },
};

/** Who has to act. "us" is Northwind for its merchant, "issuer" the cardholder's bank. */
export type Party = "us" | "issuer" | "scheme";
export type StepKey = "opened" | "reply" | "answer" | "escalation" | "response" | "arbitration";
export interface RouteStep {
  key: StepKey;
  by: Party;
  /** Calendar days the scheme gives, from the step before. Null when it sets none. */
  days: number | null;
}
export type RouteName = "visa_fraud" | "visa_other" | "mastercard";

/**
 * The path a dispute takes when neither side gives in. Visa fraud disputes have no ordinary reply: the first answer is
 * already a pre-arbitration attempt, and it is Northwind, not the issuer, that files for arbitration.
 */
export const ROUTES: Record<RouteName, readonly RouteStep[]> = {
  visa_fraud: [
    { key: "opened", by: "issuer", days: null },
    { key: "reply", by: "us", days: 30 },
    { key: "answer", by: "issuer", days: 30 },
    { key: "arbitration", by: "us", days: 10 },
  ],
  visa_other: [
    { key: "opened", by: "issuer", days: null },
    { key: "reply", by: "us", days: 30 },
    { key: "escalation", by: "issuer", days: 30 },
    { key: "response", by: "us", days: 30 },
    { key: "arbitration", by: "issuer", days: 10 },
  ],
  mastercard: [
    { key: "opened", by: "issuer", days: null },
    { key: "reply", by: "us", days: 45 },
    { key: "escalation", by: "issuer", days: 30 },
    { key: "response", by: "us", days: 30 },
    { key: "arbitration", by: "issuer", days: 15 },
  ],
};
export const routeOf = (network: Network, reason: DisputeReason): RouteName => (network === "mastercard" ? "mastercard" : reason === "fraud" ? "visa_fraud" : "visa_other");

/** Where the codes and days come from, and when each was read. */
export const SCHEME_SOURCES = {
  checkedOn: "2026-12-24",
  visaCodes: "https://by.visa.com/dam/VCOM/global/support-legal/documents/merchants-dispute-management-guidelines.pdf",
  visaDays: "https://wiki.private.law/en/card-scheme-rules",
  mastercard: "https://www.mastercard.us/content/dam/public/mastercardcom/na/global-site/documents/chargeback-guide.pdf",
} as const;

const plusDays = (iso: string, days: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The last day the scheme accepts a reply. The desk's own date is earlier, to leave time for approval and sending. */
export function schemeReplyLimit(d: { network: Network; reason: DisputeReason; opened_on: string }): string {
  return plusDays(d.opened_on, ROUTES[routeOf(d.network, d.reason)][1]!.days!);
}

/** What can be recorded once a reply is out. */
export const STEP_EVENTS = ["issuer_gave_in", "issuer_pushed_back", "we_answered", "we_gave_in", "arbitration_filed", "ruled_won", "ruled_lost"] as const;
export type StepEvent = (typeof STEP_EVENTS)[number];
export interface CaseEvent {
  event: StepEvent;
  /** ISO date. */
  on: string;
}
export interface CaseState {
  route: RouteName;
  steps: Array<RouteStep & { state: "done" | "now" | "later"; on: string | null; limit: string | null }>;
  /** Whose move it is. Null once the case is over. */
  turn: Party | null;
  /** The scheme's last day for the move that is due. Null when there is none, or when the date it runs from is not on record. */
  limit: string | null;
  outcome: "won" | "lost" | null;
  /** What may be recorded next. */
  next: StepEvent[];
}

interface CaseInput {
  network: Network;
  reason: DisputeReason;
  status: "open" | "ready_to_send" | "sent" | "accepted" | "closed";
  outcome: "won" | "lost" | null;
  opened_on: string;
  sent_at: string | null;
}

/** Where a dispute stands, worked out from its row and the steps recorded since the reply was sent. */
export function caseState(d: CaseInput, events: readonly CaseEvent[] = []): CaseState {
  const route = routeOf(d.network, d.reason);
  const path = ROUTES[route];
  const ourArbitration = route === "visa_fraud";
  /** The step now due, and the day each step was taken. */
  let at = 1;
  const taken: Array<string | null> = [d.opened_on.slice(0, 10)];
  let outcome = d.outcome;
  let over = d.status === "closed" || d.status === "accepted";
  let filed = false;
  if (d.status === "sent" || (d.status === "closed" && events.length > 0)) {
    taken[1] = d.sent_at?.slice(0, 10) ?? null;
    at = 2;
    over = false;
    outcome = null;
    for (const x of events) {
      if (!allowed(at, filed, over, ourArbitration).includes(x.event)) continue;
      const on = x.on.slice(0, 10);
      if (x.event === "arbitration_filed") {
        taken[at] = on;
        at = path.length - 1;
        taken[at] = on;
        filed = true;
      } else if (x.event === "issuer_pushed_back" || x.event === "we_answered") {
        taken[at] = on;
        at += 1;
      } else {
        over = true;
        outcome = x.event === "issuer_gave_in" || x.event === "ruled_won" ? "won" : "lost";
      }
    }
  }
  const limitOf = (i: number) => {
    const from = i > 0 ? taken[i - 1] : null;
    const days = path[i]?.days;
    return from && days ? plusDays(from, days) : null;
  };
  const known = d.status === "open" || d.status === "ready_to_send" || taken.length > 1;
  return {
    route,
    steps: path.map((s, i) => ({ ...s, state: i < at || (filed && i === at) ? "done" : i === at && !over ? "now" : "later", on: taken[i] ?? null, limit: known && i === at && !filed && !over ? limitOf(i) : null })),
    turn: over ? null : filed ? "scheme" : path[at]!.by,
    limit: over || filed ? null : limitOf(at),
    outcome,
    next: d.status === "sent" ? allowed(at, filed, over, ourArbitration) : [],
  };
}

function allowed(at: number, filed: boolean, over: boolean, ourArbitration: boolean): StepEvent[] {
  if (over || at < 2) return [];
  if (filed) return ["ruled_won", "ruled_lost"];
  if (at === 2) return ["issuer_gave_in", "issuer_pushed_back"];
  if (ourArbitration) return ["arbitration_filed", "we_gave_in"];
  return at === 3 ? ["we_answered", "we_gave_in"] : ["issuer_gave_in", "arbitration_filed"];
}

/**
 * Giving up money or taking on the cost of arbitration is a lead's call. On most routes it is the issuer that files for
 * arbitration; that is news, not a choice, so anyone on disputes may record it.
 */
export const needsLead = (route: RouteName, event: StepEvent): boolean => event === "we_gave_in" || (event === "arbitration_filed" && route === "visa_fraud");
