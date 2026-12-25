import { addMonths } from "./closure";

/**
 * Mastercard, Security Rules and Procedures, section 7.2.1 (merchant edition of 4 August 2026, pages 82 and 83): when a
 * trigger is met for a merchant that sells at a distance, the acquirer has 72 hours to START an investigation. It sets
 * no time to finish. If the scam is confirmed, the acquirer blocks the merchant's Mastercard and Maestro payments.
 */
export const SCAM_TRIGGERS = ["approval", "letter", "provider", "type56", "chargebacks", "refunds"] as const;
export type ScamTrigger = (typeof SCAM_TRIGGERS)[number];
/** These three count only in a merchant's first six months with Mastercard. */
export const NEW_ONLY: readonly ScamTrigger[] = ["type56", "chargebacks", "refunds"];
export const SCAM_RULES = { hours: 72, newMonths: 6, minTries: 25, floor: 0.3, drop: 0.5, days: 3, baselineDays: 7, refundShare: 0.05, refundPurchases: 500 } as const;
export const SCAM_SOURCES = {
  checkedOn: "2026-12-25",
  mastercard: "https://www.mastercard.com/content/dam/mccom/shared/business/support/rules-pdfs/SPME-Manual.pdf",
  checkout: "https://www.checkout.com/docs/business-operations/manage-disputes/scheme-monitoring-programs",
} as const;

/** What an investigator looks at. The list is Northwind's own; the rule names none. */
export const SCAM_CHECKS = ["identity", "shop", "delivery", "customers", "money"] as const;
export type ScamCheck = (typeof SCAM_CHECKS)[number];
export type CheckAnswer = "ok" | "concern";
export const SCAM_KINDS = ["purchase", "advance_fee", "investment", "impersonation", "romance"] as const;
export type ScamKind = (typeof SCAM_KINDS)[number];

const HOUR = 3_600_000;
export const dueAt = (metAt: string): string => new Date(Date.parse(metAt) + SCAM_RULES.hours * HOUR).toISOString();
export const hoursLeft = (due: string, now: string): number => (Date.parse(due) - Date.parse(now)) / HOUR;
/** The first six months, counted from the day the merchant joined Northwind. */
export const isNewMerchant = (onboardedOn: string, on: string): boolean => on.slice(0, 10) <= addMonths(onboardedOn, SCAM_RULES.newMonths);

export interface ApprovalDay {
  day: string;
  channel: string;
  payment_count: number;
  failed_payments: number;
}
export interface ApprovalSignal {
  /** Approved share of online tries over the last three days, and over the seven days before. */
  rate: number;
  before: number | null;
  tries: number;
  /** The end of the day on which the trigger was first met. */
  metAt: string;
}
/**
 * The approval trigger, read from daily totals: 25 tries or more in three days, with fewer than 30% approved or a fall
 * of 50 points against the seven days before. The clock starts when it was met, not when someone noticed.
 */
export function approvalSignal(days: readonly ApprovalDay[], today: string): ApprovalSignal | null {
  const shift = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
  const online = new Map<string, { ok: number; failed: number }>();
  for (const d of days) {
    if (d.channel !== "online") continue;
    const x = online.get(d.day) ?? { ok: 0, failed: 0 };
    online.set(d.day, { ok: x.ok + Number(d.payment_count), failed: x.failed + Number(d.failed_payments) });
  }
  const sum = (last: number, count: number) => {
    let [ok, failed] = [0, 0];
    for (let i = 0; i < count; i++) {
      const x = online.get(shift(last - i));
      ok += x?.ok ?? 0;
      failed += x?.failed ?? 0;
    }
    return { tries: ok + failed, rate: ok + failed ? ok / (ok + failed) : null };
  };
  // `last` is the last day of the window: -1 is yesterday, the newest day there is.
  const at = (last: number) => {
    const w = sum(last, SCAM_RULES.days);
    const b = sum(last - SCAM_RULES.days, SCAM_RULES.baselineDays);
    if (w.rate === null || w.tries < SCAM_RULES.minTries) return null;
    return w.rate < SCAM_RULES.floor || (b.rate !== null && b.rate - w.rate >= SCAM_RULES.drop) ? { rate: w.rate, before: b.rate, tries: w.tries } : null;
  };
  const now = at(-1);
  if (!now) return null;
  let first = -1;
  while (first > -14 && at(first - 1)) first--;
  return { ...now, metAt: `${shift(first + 1)}T00:00:00.000Z` };
}
/** Failed payments on the worst of three days below which the trigger cannot be met: half of 25 tries, over three days. */
export const APPROVAL_PEAK_MIN = Math.ceil((SCAM_RULES.minTries * SCAM_RULES.drop) / SCAM_RULES.days);
