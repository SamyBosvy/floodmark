import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { Portfolio } from "@/lib/desk/portfolio";
import { disputesQuery } from "@/lib/desk/queries";
import { DEFAULT_FEES, PREVENTION_SOURCES, REPLY_COST_EUR, cheapestUnder, simulatePrevention, winRateByReason, type DisputeReason, type PreventionFees, type RatioBase } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Empty, Panel, Tag } from "./bits";

const REASONS: DisputeReason[] = ["fraud", "not_received", "not_as_described", "cancelled_subscription", "duplicate"];
const TOOLS = ["rdr", "cdrn", "ethoca"] as const;

/** This month's disputes again, had some of them been refunded before they were filed: what it costs, and what it does to the ratios. */
export function EarlyRefund({ p, merchant, onMerchant }: { p: Portfolio; merchant: string | undefined; onMerchant: (id: string | undefined) => void }) {
  const { t } = useI18n();
  const f = useFmt();
  const { data: disputes } = useSuspenseQuery(disputesQuery(p.workspaceId));
  const [upTo, setUpTo] = useState(50);
  const [reasons, setReasons] = useState<DisputeReason[]>(REASONS);
  const [fees, setFees] = useState<PreventionFees>(DEFAULT_FEES);

  const withDisputes = p.active.filter((v) => v.metrics.visa_disputes_mtd + v.metrics.mc_chargebacks_mtd > 0).sort((a, b) => b.monitor.northwindEvents - a.monitor.northwindEvents);
  const one = withDisputes.find((v) => v.m.id === merchant);
  const who = one ? [one] : p.active;
  const ids = new Set(who.map((v) => v.m.id));
  const replies = disputes.filter((d) => d.type === "dispute");
  const rates = winRateByReason(replies);
  const cases = replies.filter((d) => ids.has(d.merchant_id) && d.opened_on >= p.month.start && d.opened_on < p.today);
  const sum = (pick: (v: Portfolio["active"][number]) => number) => who.reduce((s, v) => s + pick(v), 0);
  const base: RatioBase = {
    visaFraudReports: sum((v) => v.metrics.visa_fraud_mtd),
    visaDisputes: sum((v) => v.metrics.visa_disputes_mtd),
    visaPayments: sum((v) => v.metrics.visa_online_mtd),
    mcChargebacks: sum((v) => v.metrics.mc_chargebacks_mtd),
    mcPaymentsLastMonth: sum((v) => v.metrics.mc_payments_last_month),
  };
  const th = p.thresholds;
  // Northwind as a whole is read against Visa's acquirer lines, a merchant against Northwind's own.
  const lines = one ? [th.nwAct, th.nwWatch] : [th.visaPortfolioLine2, th.visaPortfolioLine1];
  const r = simulatePrevention(cases, { upTo, reasons }, fees, rates, base);
  const top = Math.max(100, Math.ceil(Math.max(0, ...cases.map((c) => c.amount)) / 10) * 10);
  const money = (x: number) => `${x < 0 ? "−" : "+"}${f.eur(Math.abs(x))}`;
  const kept = r.visa.removed + r.mastercard.removed;
  const th2 = "px-4 py-2 font-medium";
  const fee = (key: keyof PreventionFees) => (
    <div key={key} className="space-y-1.5">
      <Label htmlFor={`fee-${key}`}>{t(`early.fee.${key}`)}</Label>
      <Input id={`fee-${key}`} type="number" min={0} max={500} step={1} className="tap" value={fees[key]} onChange={(e) => setFees((x) => ({ ...x, [key]: Math.min(500, Math.max(0, Number(e.target.value) || 0)) }))} />
    </div>
  );
  const link = "underline underline-offset-4";
  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-[27rem_minmax(0,1fr)]">
        <Panel title={t("early.rule")} hint={t("early.ruleHint")}>
          <div className="space-y-5 px-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="early-who">{t("early.who")}</Label>
              <Select value={one?.m.id ?? "all"} onValueChange={(x) => onMerchant(x === "all" ? undefined : x)}>
                <SelectTrigger id="early-who" className="tap bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("early.everyone")}</SelectItem>
                  {withDisputes.map((v) => (
                    <SelectItem key={v.m.id} value={v.m.id}>
                      {v.m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{t("early.upTo")}</span>
                <span className="num font-medium">{f.eur(Math.min(upTo, top))}</span>
              </div>
              <Slider min={0} max={top} step={5} value={[Math.min(upTo, top)]} onValueChange={(x) => setUpTo(x[0] ?? 0)} aria-label={t("early.upTo")} className="py-3" />
            </div>
            <fieldset>
              <legend className="text-sm font-medium">{t("early.reasons")}</legend>
              {REASONS.map((x) => (
                <label key={x} className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox checked={reasons.includes(x)} onCheckedChange={(c) => setReasons((l) => (c === true ? REASONS.filter((y) => y === x || l.includes(y)) : l.filter((y) => y !== x)))} />
                  {t(`disputeReason.${x}`)}
                </label>
              ))}
            </fieldset>
            <div className="grid grid-cols-3 items-end gap-3 border-t pt-4">{(["visaTool", "mastercardTool", "dispute"] as const).map(fee)}</div>
            <p className="text-xs text-muted-foreground">{t("early.feeNote")}</p>
          </div>
        </Panel>

        <div className="min-w-0 space-y-6">
          <Panel title={one ? one.m.name : t("early.everyone")} hint={t("early.month", { n: cases.length, month: f.month(p.month.start) })}>
            <div className="border-b px-4 py-4" aria-live="polite">
              <p className="text-lg font-semibold">{r.refunded === 0 ? t("early.none") : Math.round(r.extra) === 0 ? t("early.sameCost", { n: r.refunded }) : t(r.extra > 0 ? "early.costs" : "early.saves", { n: r.refunded, amount: f.eur(Math.abs(r.extra)) })}</p>
              {r.refunded > 0 && r.extra > 0 ? <p className="mt-1 text-sm text-muted-foreground">{t("early.perDispute", { amount: f.eur(r.extra / Math.max(1, kept), 2) })}</p> : null}
            </div>
            <dl className="grid divide-y @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
              {(
                [
                  ["visa", r.visa, lines],
                  ["mastercard", r.mastercard, [th.mcRatio]],
                ] as const
              ).map(([n, x, at]) => {
                const max = Math.max(x.before, ...at) * 1.15 || 1;
                return (
                  <div key={n} className="px-4 py-4">
                    <dt className="text-sm font-medium">{t("early.ratio", { network: t(`network.${n}`) })}</dt>
                    <dd className="mt-1">
                      <span className="num text-2xl font-medium">
                        {f.pct(x.before, 2)} → {f.pct(x.after, 2)}
                      </span>
                      <span className="relative mt-3 block h-5 bg-muted" aria-hidden="true">
                        <span className="uncovered-fill absolute inset-y-0 left-0" style={{ width: `${(x.before / max) * 100}%` }} />
                        <span className="absolute inset-y-0 left-0 bg-water" style={{ width: `${(x.after / max) * 100}%` }} />
                        {at.map((l) => (
                          <span key={l} className="absolute -bottom-1 -top-1 w-0.5 bg-foreground" style={{ left: `${(l / max) * 100}%` }} />
                        ))}
                      </span>
                      <span className="mt-2 block text-xs text-muted-foreground">
                        {t(n === "visa" ? (one ? "early.linesOwn" : "early.linesVisa") : "early.lineMastercard", { a: f.pct(at[at.length - 1]!, 2), b: f.pct(at[0]!, 2) })}{" "}
                        {n === "visa" ? t("early.reportsStay", { n: base.visaFraudReports }) : ""}
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Panel>

          <Panel title={t("early.underTitle")} hint={t("early.underHint")}>
            <ul className="divide-y text-sm">
              {[...lines].map((l) => {
                const x = cheapestUnder(l, cases, fees, rates, base);
                return (
                  <li key={l} className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-3 px-4 py-3">
                    <Tag level={x.kind === "already" ? "safe" : x.kind === "impossible" ? "act" : "watch"}>{t("early.below", { line: f.pct(l, 2) })}</Tag>
                    <span>
                      {x.kind === "already"
                        ? t("early.already")
                        : x.kind === "impossible"
                          ? t("early.impossible", { floor: f.pct(x.floor, 2) })
                          : `${t(x.extra > 0 ? "early.way" : "early.waySaves", { n: x.count, extra: f.eur(Math.abs(x.extra)) })} ${t("early.wayLargest", { largest: f.eur(x.largest, 2) })}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title={t("early.byReason")} hint={t("early.byReasonHint", { cost: f.eur(REPLY_COST_EUR) })}>
            {r.byReason.length === 0 ? (
              <Empty>{t("early.none")}</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className={th2}>{t("desk.winRateCol.reason")}</th>
                      <th className={cn(th2, "text-right")}>{t("early.col.count")}</th>
                      <th className={cn(th2, "text-right")}>{t("early.col.wait")}</th>
                      <th className={cn(th2, "text-right")}>{t("early.col.refund")}</th>
                      <th className={cn(th2, "text-right")}>{t("early.col.extra")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.byReason.map((x) => (
                      <tr key={x.reason}>
                        <td className="px-4 py-2">{t(`disputeReason.${x.reason}`)}</td>
                        <td className="num px-4 py-2 text-right">{x.count}</td>
                        <td className="num px-4 py-2 text-right">{f.eur(x.wait)}</td>
                        <td className="num px-4 py-2 text-right">{f.eur(x.refund)}</td>
                        <td className={cn("num px-4 py-2 text-right font-medium", x.extra > 0 ? "text-act" : "text-safe")}>{money(x.extra)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 font-medium">
                      <td className="px-4 py-2">{t("common.total")}</td>
                      <td className="num px-4 py-2 text-right">{r.refunded}</td>
                      <td className="num px-4 py-2 text-right">{f.eur(r.wait)}</td>
                      <td className="num px-4 py-2 text-right">{f.eur(r.refund)}</td>
                      <td className="num px-4 py-2 text-right">{money(r.extra)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      </div>

      <Panel className="mt-6" title={t("early.toolsTitle")} hint={t("early.toolsHint")}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                {(["name", "how", "time", "counts"] as const).map((k) => (
                  <th key={k} className={th2}>
                    {t(`early.toolCol.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y align-top">
              {TOOLS.map((x) => (
                <tr key={x}>
                  <td className="px-4 py-2 font-medium">{t(`early.tool.${x}.name`)}</td>
                  <td className="px-4 py-2">{t(`early.tool.${x}.how`)}</td>
                  <td className="px-4 py-2">{t(`early.tool.${x}.time`)}</td>
                  <td className="px-4 py-2">{t(`early.tool.${x}.counts`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          {t("early.limits")} {t("desk.rules.checked", { date: f.date(PREVENTION_SOURCES.checkedOn) })}{" "}
          {(["visaRatio", "fraudReports", "tools", "toolPrices", "disputeFee"] as const).map((k, i) => (
            <span key={k}>
              {i ? ", " : ""}
              <a className={link} href={PREVENTION_SOURCES[k]} target="_blank" rel="noopener">
                {t(`early.source.${k}`)}
              </a>
            </span>
          ))}
          .
        </p>
      </Panel>
    </>
  );
}
