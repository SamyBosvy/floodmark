import type { Network } from "./scheme";
import type { DisputeReason } from "./types";

/**
 * Visa's Compelling Evidence 3.0: a card-absent fraud claim (10.4) falls when two earlier, undisputed payments show the
 * same customer. Rules as of 24 October 2026.
 */
export const CE3_MATCHES = ["device", "ip", "account", "address"] as const;
export type Ce3Match = (typeof CE3_MATCHES)[number];
/** More than this many days before the dispute. */
const MIN_AGE = 120;
/** And no more than this. Visa's merchant guide counts it from the disputed payment; counting from the dispute is stricter. */
const MAX_AGE = 365;
export const CE3_DESCRIPTION_MAX = 80;

export interface EarlierPayment {
  paidOn: string;
  /** What was bought. Visa wants it for the earlier payments too. */
  bought: string;
  reportedAsFraud: boolean;
}
export interface Ce3Input {
  payments: [EarlierPayment, EarlierPayment];
  matches: Ce3Match[];
  /** What the disputed payment was for. */
  bought: string;
}
export type Ce3Problem = "not_visa_fraud" | "too_recent" | "too_old" | "same_payment" | "reported" | "no_device_or_ip" | "one_match" | "description";

const shift = (iso: string, days: number) => new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The first and last day an earlier payment may have. */
export const ce3Window = (openedOn: string) => ({ from: shift(openedOn, -MAX_AGE), to: shift(openedOn, -MIN_AGE - 1) });
export const ce3Applies = (d: { network: Network; reason: DisputeReason }): boolean => d.network === "visa" && d.reason === "fraud";

/** What still stands in the way. An empty list means the claim meets the rule. */
export function checkCe3(d: { network: Network; reason: DisputeReason; opened_on: string }, i: Ce3Input): Ce3Problem[] {
  if (!ce3Applies(d)) return ["not_visa_fraud"];
  const { from, to } = ce3Window(d.opened_on);
  const [a, b] = i.payments;
  const out: Ce3Problem[] = [];
  const days = i.payments.map((p) => p.paidOn).filter(Boolean);
  if (days.length < 2 || days.some((x) => x > to)) out.push("too_recent");
  if (days.some((x) => x < from)) out.push("too_old");
  if (a.paidOn && a.paidOn === b.paidOn && a.bought.trim() !== "" && a.bought.trim() === b.bought.trim()) out.push("same_payment");
  if (a.reportedAsFraud || b.reportedAsFraud) out.push("reported");
  const matches = new Set(i.matches);
  if (!matches.has("device") && !matches.has("ip")) out.push("no_device_or_ip");
  if (matches.size < 2) out.push("one_match");
  if ([i.bought, a.bought, b.bought].some((x) => x.trim().length < 3)) out.push("description");
  return out;
}

const WORDS: Record<Ce3Match, string> = { device: "device", ip: "IP address", account: "customer account", address: "delivery address" };
/** The evidence as it is kept on file, in the language the replies to a scheme are written in. */
export function ce3Text(i: Ce3Input): string {
  const [a, b] = [...i.payments].sort((x, y) => x.paidOn.localeCompare(y.paidOn)) as [EarlierPayment, EarlierPayment];
  const list = CE3_MATCHES.filter((m) => i.matches.includes(m)).map((m) => WORDS[m]);
  return `Two earlier payments on the same card, on ${a.paidOn} (${a.bought.trim()}) and ${b.paidOn} (${b.bought.trim()}), neither reported as fraud. The disputed payment was for: ${i.bought.trim()}. The same in all three: ${list.join(", ")}.`;
}
