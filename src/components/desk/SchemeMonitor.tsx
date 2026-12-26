import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type TKey } from "@/i18n";
import type { Portfolio } from "@/lib/desk/portfolio";
import { disputesQuery, evidenceQuery } from "@/lib/desk/queries";
import { FINE_STEPS, PROGRAMMES, PROGRAMME_SOURCES, contributions, merchantsToFix, monthFine, portfolioLevel, totalFines, type Level, type Tier } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { LevelTag, Panel, Tag } from "./bits";

type Scheme = "visa" | "mastercard";
const SHOWN = 10;

/** Northwind as Visa and Mastercard see it: where it stands, who lifts it, what is left out, and what it can cost. */
export function SchemeMonitor({ p }: { p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const { data: disputes } = useSuspenseQuery(disputesQuery(p.workspaceId));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(p.workspaceId));
  const [scheme, setScheme] = useState<Scheme>("visa");
  const th = p.thresholds;
  const names = new Map(p.active.map((v) => [v.m.id, v.m.name]));

  // Mastercard's announced count: every fraud report, and every chargeback that is not about fraud.
  const mine = disputes.filter((d) => names.has(d.merchant_id) && d.opened_on >= p.month.start && d.opened_on < p.today);
  const gmapEvents = new Map<string, number>();
  for (const d of mine) if (d.network === "mastercard" && (d.type === "fraud_report" || d.reason !== "fraud")) gmapEvents.set(d.merchant_id, (gmapEvents.get(d.merchant_id) ?? 0) + 1);
  const rows = {
    visa: p.active.map((v) => ({ id: v.m.id, events: v.monitor.visaEvents, payments: v.metrics.visa_online_mtd })),
    mastercard: p.active.map((v) => ({ id: v.m.id, events: gmapEvents.get(v.m.id) ?? 0, payments: v.metrics.mc_payments_last_month })),
  };
  const read = { visa: contributions(rows.visa), mastercard: contributions(rows.mastercard) };
  const lines = { visa: [th.visaPortfolioLine1, th.visaPortfolioLine2] as const, mastercard: [PROGRAMMES.gmap.line1, PROGRAMMES.gmap.line2] as const };
  const minimum = { visa: th.visaMinEvents, mastercard: PROGRAMMES.gmap.minEvents };
  const level = (s: Scheme): Level => (s === "visa" ? portfolioLevel(read.visa.ratio, th) : read.mastercard.ratio >= lines.mastercard[1] ? "act" : read.mastercard.ratio >= lines.mastercard[0] ? "watch" : "safe");
  const now = read[scheme];
  const top = now.rows.filter((r) => r.push > 0).slice(0, SHOWN);
  const widest = Math.max(...top.map((r) => r.push), 1e-9);
  const fix = lines[scheme].map((l) => merchantsToFix(rows[scheme], l));

  // A fraud report that meets Compelling Evidence 3.0 is left out of Visa's ratio.
  const proven = new Set(evidence.filter((e) => e.type === "purchase_history").map((e) => e.dispute_id));
  const ce3 = mine.filter((d) => d.network === "visa" && d.type === "dispute" && d.reason === "fraud" && proven.has(d.id)).length;
  const visaLevel = level("visa");
  const fee = visaLevel === "safe" ? 0 : PROGRAMMES.visaFee[visaLevel];
  const cell = "px-4 py-2.5";
  const points = (x: number) => t("schemes.points", { x: f.num(x * 100, 3) });
  const link = "underline underline-offset-4";

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {(["visa", "mastercard"] as const).map((s) => {
          const x = read[s];
          const at = lines[s];
          const max = Math.max(x.ratio, at[1]) * 1.2;
          return (
            <Panel key={s} title={t(`schemes.stand.${s}`)} hint={t(`schemes.standHint.${s}`, { date: f.date(PROGRAMMES.gmap.from) })} actions={<LevelTag level={level(s)} />}>
              <div className="space-y-3 px-4 py-4 text-sm">
                <p className="num text-3xl font-medium">{f.pct(x.ratio, 2)}</p>
                <div className="relative h-5 bg-muted" aria-hidden="true">
                  <div className="absolute inset-y-0 left-0 bg-water" style={{ width: `${(x.ratio / max) * 100}%` }} />
                  {at.map((l) => (
                    <div key={l} className="absolute -bottom-1 -top-1 w-0.5 bg-foreground" style={{ left: `${(l / max) * 100}%` }} />
                  ))}
                </div>
                <p>{t(`schemes.standText.${s}`, { events: f.num(x.events), payments: f.num(x.payments), a: f.pct(at[0], 1), b: f.pct(at[1], 1) })}</p>
                <p className="text-muted-foreground">
                  {x.events < minimum[s] ? t("schemes.belowMinimum", { events: f.num(x.events), min: f.num(minimum[s]) }) : t("schemes.aboveMinimum", { min: f.num(minimum[s]) })}
                  {s === "visa" && fee ? ` ${t("schemes.fee", { fee, total: f.num(Math.max(x.events, minimum.visa) * fee) })}` : ""}
                </p>
              </div>
            </Panel>
          );
        })}
      </div>

      <Panel
        title={t("schemes.pushTitle")}
        hint={t("schemes.pushHint")}
        actions={
          <div className="inline-flex border" role="group" aria-label={t("schemes.pushTitle")}>
            {(["visa", "mastercard"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scheme === s} onClick={() => setScheme(s)} className={cn("tap px-3 text-sm font-medium", scheme === s ? "bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>
                {t(`network.${s}`)}
              </button>
            ))}
          </div>
        }
      >
        <div className="border-b px-4 py-3 text-sm" aria-live="polite">
          {fix.map((n, i) => {
            const vars = { line: f.pct(lines[scheme][i]!, 1), n: n ?? 0 };
            return <p key={i}>{n === 0 ? t("schemes.fixNone", vars) : t("schemes.fix", vars)}</p>;
          })}
        </div>
        <ul className="divide-y text-sm">
          {top.map((r) => (
            <li key={r.id} className="grid items-center gap-x-4 gap-y-1 px-4 py-2 md:grid-cols-[14rem_minmax(0,1fr)_7rem_15rem]">
              <Link to="/merchants/$merchantId" params={{ merchantId: r.id }} search={{ tab: "disputes" }} className="truncate font-medium underline-offset-4 hover:underline">
                {names.get(r.id)}
              </Link>
              <span className="h-3 bg-muted" aria-hidden="true">
                <span className="block h-full bg-act" style={{ width: `${(r.push / widest) * 100}%` }} />
              </span>
              <span className="num md:text-right">+{points(r.push)}</span>
              <span className="num text-xs text-muted-foreground md:text-right">{t("schemes.rowNote", { events: r.events, all: now.events, own: f.pct(r.own, 1) })}</span>
            </li>
          ))}
        </ul>
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          {t("schemes.pushNote", { n: now.rows.filter((r) => r.push > 0).length })}{" "}
          <Link to="/plans" className={link}>
            {t("plan.title")}
          </Link>
        </p>
      </Panel>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title={t("schemes.outTitle")} hint={t("schemes.outHint")}>
          <ul className="divide-y text-sm">
            <li className={cell}>
              {t("schemes.out.early")}{" "}
              <Link to="/monitor" search={{ view: "early" }} className={link}>
                {t("early.tab")}
              </Link>
            </li>
            <li className={cell}>
              {t("schemes.out.ce3")} {ce3 ? t("schemes.out.ce3Now", { n: ce3, before: f.pct(read.visa.ratio, 2), after: f.pct(Math.max(0, read.visa.events - ce3) / Math.max(1, read.visa.payments), 2) }) : t("schemes.out.ce3None")}
            </li>
            <li className={cell}>{t("schemes.out.present")}</li>
            <li className={cell}>{t("schemes.out.won")}</li>
            <li className={cell}>{t("schemes.out.merchant")}</li>
          </ul>
        </Panel>
        <FineLadder p={p} />
      </div>

      <RuleTable p={p} />
    </div>
  );
}

function FineLadder({ p }: { p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const [months, setMonths] = useState(6);
  const [chargebacks, setChargebacks] = useState(120);
  const th = p.thresholds;
  const tier: Tier = chargebacks >= PROGRAMMES.high.chargebacks ? "high" : "ecm";
  const near = [...p.active].sort((a, b) => b.metrics.mc_chargebacks_mtd - a.metrics.mc_chargebacks_mtd)[0];
  const cell = "px-4 py-2";
  return (
    <Panel title={t("schemes.fineTitle")} hint={t("schemes.fineHint", { n: th.mcMinChargebacks, ratio: f.pct(th.mcRatio, 1) })}>
      <div className="space-y-4 px-4 py-4 text-sm">
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{t("schemes.months")}</span>
            <span className="num font-medium">{months}</span>
          </div>
          <Slider min={1} max={24} step={1} value={[months]} onValueChange={(x) => setMonths(x[0] ?? 1)} aria-label={t("schemes.months")} className="py-3" />
        </div>
        <div className="flex items-end justify-between gap-3">
          <Label htmlFor="fine-count" className="leading-snug">
            {t("schemes.count")}
          </Label>
          <Input id="fine-count" type="number" min={th.mcMinChargebacks} max={5000} className="tap num w-28" value={chargebacks} onChange={(e) => setChargebacks(Math.max(0, Math.min(5000, Math.round(Number(e.target.value) || 0))))} />
        </div>
        {chargebacks < th.mcMinChargebacks ? (
          <p>{t("schemes.noFine", { n: th.mcMinChargebacks })}</p>
        ) : (
          <p className="text-base font-semibold" aria-live="polite">
            {t("schemes.fineTotal", { months, total: f.eur(totalFines(months, tier, chargebacks)), last: f.eur(monthFine(months, tier, chargebacks)) })}
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-y bg-muted text-xs text-muted-foreground">
            <tr>
              <th className={cn(cell, "font-medium")}>{t("schemes.fineCol.month")}</th>
              <th className={cn(cell, "text-right font-medium")}>{t("schemes.fineCol.ecm")}</th>
              <th className={cn(cell, "text-right font-medium")}>{t("schemes.fineCol.high")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {FINE_STEPS.map((s) => {
              const here = months >= s.from && months <= s.to;
              return (
                <tr key={s.from} className={cn(here && "bg-accent font-medium")}>
                  <td className={cell}>{s.to === Infinity ? t("schemes.fromMonth", { n: s.from }) : s.from === s.to ? s.from : `${s.from}–${s.to}`}</td>
                  <td className={cn(cell, "num text-right")}>{f.eur(s.ecm)}</td>
                  <td className={cn(cell, "num text-right")}>
                    {f.eur(s.high)}
                    {s.from >= PROGRAMMES.recovery.fromMonth ? " +" : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        {t("schemes.fineNote", { fee: f.eur(PROGRAMMES.recovery.perChargeback), n: PROGRAMMES.recovery.above })} {near ? t("schemes.nearest", { name: near.m.name, count: near.metrics.mc_chargebacks_mtd, n: th.mcMinChargebacks }) : null}
      </p>
    </Panel>
  );
}

function RuleTable({ p }: { p: Portfolio }) {
  const { t } = useI18n();
  const f = useFmt();
  const th = p.thresholds;
  const pc = (x: number) => f.pct(x, 1);
  const g = PROGRAMMES.gmap;
  const count = (n: number) => t("schemes.min.events", { n: f.num(n) });
  // One line per rule: who it is about, the line, the smallest size it applies to, since when, and where it was read.
  const rows: Array<{ key: string; scheme: Scheme; line: string; min: string; since: string; source: keyof typeof PROGRAMME_SOURCES; planned?: boolean }> = [
    { key: "visaMerchant", scheme: "visa", line: pc(th.visaMerchantRatio), min: count(th.visaMinEvents), since: "2026-04-01", source: "visa" },
    { key: "visaAbove", scheme: "visa", line: pc(th.visaPortfolioLine1), min: count(th.visaMinEvents), since: "2025-06-01", source: "visa" },
    { key: "visaExcessive", scheme: "visa", line: pc(th.visaPortfolioLine2), min: count(th.visaMinEvents), since: "2025-06-01", source: "visa" },
    { key: "visaTesting", scheme: "visa", line: f.pct(0.2), min: t("schemes.min.tries", { n: f.num(300_000) }), since: "2025-06-01", source: "visa" },
    { key: "ecm", scheme: "mastercard", line: pc(th.mcRatio), min: t("schemes.min.chargebacks", { n: th.mcMinChargebacks }), since: "", source: "mastercard" },
    { key: "hecm", scheme: "mastercard", line: pc(PROGRAMMES.high.ratio), min: t("schemes.min.chargebacks", { n: PROGRAMMES.high.chargebacks }), since: "", source: "mastercard" },
    { key: "efm", scheme: "mastercard", line: pc(0.005), min: t("schemes.min.efm", { n: f.num(1_000), amount: f.eur(50_000) }), since: "", source: "mastercardFraud" },
    { key: "hda", scheme: "mastercard", line: pc(g.line1), min: count(g.minEvents), since: g.from, source: "gmap", planned: true },
    { key: "eda", scheme: "mastercard", line: pc(g.line2), min: count(g.minEvents), since: g.from, source: "gmap", planned: true },
    { key: "hdm", scheme: "mastercard", line: f.pct(0.05), min: t("schemes.min.gmap", { n: 5, amount: f.num(5_000) }), since: g.from, source: "gmap", planned: true },
    { key: "edm", scheme: "mastercard", line: f.pct(0.5), min: t("schemes.min.gmap", { n: 5, amount: f.num(10_000) }), since: g.from, source: "gmap", planned: true },
    { key: "ecmLater", scheme: "mastercard", line: t("schemes.ecmLater"), min: t("schemes.min.chargebacks", { n: 100 }), since: "2029-01-01", source: "gmap", planned: true },
  ];
  const cell = "px-4 py-2 align-top";
  return (
    <Panel title={t("schemes.rulesTitle", { date: f.date(PROGRAMMES.checkedOn) })} hint={t("schemes.rulesHint")}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs text-muted-foreground">
            <tr>
              {(["rule", "line", "min", "since", "source"] as const).map((k) => (
                <th key={k} className={cn(cell, "font-medium")}>
                  {t(`schemes.ruleCol.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.key}>
                <td className={cell}>
                  <span className="font-medium">{t(`network.${r.scheme}`)}</span>: {t(`schemes.rule.${r.key}` as TKey)}
                </td>
                <td className={cn(cell, "num")}>{r.line}</td>
                <td className={cell}>{r.min}</td>
                <td className={cell}>
                  {r.planned ? <Tag level="neutral">{t("schemes.reported", { date: f.date(r.since) })}</Tag> : r.since ? f.date(r.since) : t("schemes.inForce")}
                </td>
                <td className={cell}>
                  <a href={PROGRAMME_SOURCES[r.source]} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                    {t(`schemes.source.${r.source}`)}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        {t("schemes.rulesNote")}{" "}
        <a href={PROGRAMME_SOURCES.visaFee} target="_blank" rel="noreferrer" className="underline underline-offset-4">
          {t("schemes.source.visaFee")}
        </a>
      </p>
    </Panel>
  );
}
