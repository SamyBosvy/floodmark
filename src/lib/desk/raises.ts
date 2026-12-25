import { translate, type Locale } from "@/i18n";
import { eur, num, pct } from "@/lib/format";
import { RAISE_RULES, raiseTriggers, startingReserve, type RaiseTrigger } from "@/lib/risk";
import type { MerchantView, Portfolio } from "./portfolio";
import type { DecisionRow, ProposalJson, TrendRow } from "./types";

export interface Raise {
  v: MerchantView;
  triggers: RaiseTrigger[];
  proposal: ProposalJson;
  /** Held or already on its way, and where the raise takes it. */
  from: number;
  to: number;
  /** A sole trader is a person: the reason has to come from a person too, so it is never sent in a batch. */
  byHand: boolean;
}
/** What is held, or the higher amount an approved reserve is still growing to. */
export const reserveComing = (v: MerchantView): number => Math.max(v.exposure.reserveHeld, v.reserve?.target_balance ?? 0);

/**
 * The raises the triggers call for, biggest first. Floodmark works out the amount and writes the reason; a person sends
 * it and a second one approves. A merchant with a proposal under review, or a limit or delay waiting, is left alone.
 */
export function raisesOf(p: Portfolio, trends: readonly TrendRow[], decisions: readonly DecisionRow[]): Raise[] {
  const waiting = new Set(decisions.filter((d) => d.status === "Submitted" && d.kind !== "dispute_reply" && d.kind !== "score_override").map((d) => d.merchant_id));
  const byId = new Map(trends.map((r) => [r.merchant_id, r]));
  return p.active
    .flatMap((v): Raise[] => {
      const r = byId.get(v.m.id);
      if (!r || waiting.has(v.m.id)) return [];
      const at = (list: number[], back: number) => Number(list[list.length - 1 - back] ?? 0);
      const daysAt = (back: number) => (at(r.late_sales_30, back) > 0 ? at(r.late_days_30, back) / at(r.late_sales_30, back) : 0);
      const from = reserveComing(v);
      const target = v.exposure.targetReserve;
      const triggers = raiseTriggers({ futureNow: at(r.late_days_30, 0) / 30, future4: at(r.late_days_30, 4) / 30, daysNow: daysAt(0), days8: daysAt(8), target, uncovered: v.exposure.uncovered, reserve: from });
      const wanted = startingReserve(v.exposure);
      if (!triggers.length || wanted - from < RAISE_RULES.minRaise) return [];
      const perPoint = (v.payout.avgDailyCardSales30 * (v.reserve?.days_held ?? 0)) / 100;
      const points = v.reserve?.type === "rolling" && perPoint > 0 ? Math.ceil(wanted / perPoint) : Infinity;
      const rolling = points <= RAISE_RULES.maxRolling * 100;
      return [{ v, triggers, from, to: rolling ? points * perPoint : wanted, proposal: rolling ? { type: "rolling", percentage: points / 100, daysHeld: v.reserve!.days_held } : { type: "fixed", amount: wanted }, byHand: v.m.legal_form === "sole_trader" }];
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from));
}

export function triggerText(x: RaiseTrigger, lang: Locale): string {
  if (x.kind === "thin" && x.share < 0.005) return translate(lang, "delivery.trigger.none");
  if (x.kind === "thin") return translate(lang, "delivery.trigger.thin", { share: pct(x.share, lang) });
  if (x.kind === "longer") return translate(lang, "delivery.trigger.longer", { from: num(x.from, lang), to: num(x.to, lang) });
  return translate(lang, "delivery.trigger.growth", { from: eur(x.from, lang), to: eur(x.to, lang) });
}
/** The reason that goes with the proposal: which trigger, and what the raise does. */
export const raiseReason = (x: Raise, lang: Locale): string =>
  `${translate(lang, "delivery.reasonStart")} ${x.triggers.map((y) => triggerText(y, lang)).join(" ")} ${translate(lang, "delivery.reasonEnd", { from: eur(x.from, lang), to: eur(x.to, lang), band: x.v.band })}`;
