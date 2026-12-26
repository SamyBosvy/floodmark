import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { BandTag, Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { CreditForm, CreditOnRecord, Fact } from "@/components/desk/Credit";
import { useFmt } from "@/hooks/use-fmt";
import { useRowKeys } from "@/hooks/use-row-keys";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { creditReviews, creditState, type CreditReview, type CreditState } from "@/lib/desk/credit-log";
import type { MerchantView } from "@/lib/desk/portfolio";
import { auditQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { CREDIT_RULES, creditAuthority, type Level } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/credit")({
  validateSearch: z.object({ m: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.credit.title} · ${en.app.name}` }, { name: "description", content: en.credit.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery]),
  component: CreditPage,
});

const ORDER: CreditState[] = ["waiting", "deferred", "needed", "expired", "declined", "valid", "none"];
const LEVEL: Record<CreditState, Level | "neutral"> = { waiting: "watch", deferred: "watch", needed: "act", expired: "act", declined: "act", valid: "safe", none: "neutral" };

function CreditPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const latest = new Map<string, CreditReview>();
  for (const r of creditReviews(audit)) if (!latest.has(r.merchantId)) latest.set(r.merchantId, r);
  const all = p.active.map((v) => ({ v, r: latest.get(v.m.id), state: creditState(v, latest.get(v.m.id), p.today) }));
  // A merchant opened from its own page is shown even when no review is due.
  const rows = all.filter((x) => x.state !== "none" || x.v.m.id === search.m).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.v.exposure.ead - a.v.exposure.ead);
  // The list is sorted by state, so a decision moves its merchant: the page stays with it.
  const [first] = useState(rows[0]?.v.m.id);
  const selected = rows.find((x) => x.v.m.id === (search.m ?? first)) ?? rows[0];
  const open = (m: string) => navigate({ to: ".", search: { m }, replace: true, resetScroll: false });
  useRowKeys(rows.map((x) => x.v.m.id), selected?.v.m.id, open);
  const count = (...s: CreditState[]) => rows.filter((x) => s.includes(x.state)).length;
  return (
    <>
      <PageHeader title={t("credit.title")} lead={t("credit.lead")} />
      <p className="mb-4 text-sm">{t("credit.summary", { needed: count("needed", "expired", "deferred"), waiting: count("waiting"), valid: count("valid") })}</p>
      <div className="grid items-start gap-6 lg:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[25rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel title={t("credit.list")}>
            {rows.length === 0 ? <Empty>{t("credit.empty")}</Empty> : null}
            <ul className="divide-y lg:max-h-[calc(100dvh-19rem)] lg:min-h-80 lg:overflow-y-auto">
              {rows.map(({ v, state }) => (
                <li key={v.m.id}>
                  <button type="button" data-row={v.m.id} aria-current={v.m.id === selected?.v.m.id ? "true" : undefined} onClick={() => open(v.m.id)} className={cn("w-full space-y-1.5 px-4 py-2.5 text-left text-sm hover:bg-accent", v.m.id === selected?.v.m.id && "bg-accent")}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{v.m.name}</span>
                      <span className="num shrink-0">{f.eur(v.exposure.ead)}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <BandTag band={v.band} />
                      <Tag level={LEVEL[state]}>{t(`credit.state.${state}`)}</Tag>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        {selected ? <Selected key={`${selected.v.m.id}-${selected.r?.id ?? ""}-${selected.r?.decision ? 1 : 0}`} {...selected} may={can.propose} sector={td(`sector.${selected.v.m.sector}`)} /> : null}
      </div>
      <Panel title={t("credit.rulesTitle")} hint={t("common.assumption")} className="mt-6">
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          <li>{t("credit.rule.who", { amount: f.eur(CREDIT_RULES.exposure), high: f.eur(CREDIT_RULES.exposureHighRisk) })}</li>
          <li>{t("credit.rule.terms")}</li>
          <li>{t("credit.rule.authority", { amount: f.eur(CREDIT_RULES.committee), n: CREDIT_RULES.quorum })}</li>
          <li>{t("credit.rule.valid", { long: f.days(CREDIT_RULES.validDays.A), short: f.days(CREDIT_RULES.validDays.D) })}</li>
          <li>
            {t("credit.rule.source")}{" "}
            <a href="https://www.occ.gov/publications-and-resources/publications/comptrollers-handbook/files/merchant-processing/pub-ch-merchant-processing.pdf" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              OCC, Merchant Processing (2014)
            </a>
            ,{" "}
            <a href="https://fdic.gov/regulations/examinations/credit_card/ch19.html" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              FDIC, Credit Card Activities Manual, XIX (2007)
            </a>
            .
          </li>
        </ul>
      </Panel>
    </>
  );
}

function Selected({ v, r, state, may, sector }: { v: MerchantView; r: CreditReview | undefined; state: CreditState; may: boolean; sector: string }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const [again, setAgain] = useState(false);
  const open = !r || again || state === "expired";
  return (
    <div className="min-w-0 space-y-6">
      <Panel
        title={v.m.name}
        hint={`${sector} · ${t(creditAuthority(v.exposure.ead) === "committee" ? "credit.forCommittee" : "credit.forLead")}`}
        actions={
          <div className="flex gap-2">
            {r?.decision && !open && may ? (
              <Button type="button" variant="outline" size="sm" className="tap" onClick={() => setAgain(true)}>
                {t("credit.newReview")}
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm" className="tap">
              <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }}>
                {t("exposure.action.openMerchant")}
              </Link>
            </Button>
          </div>
        }
      >
        <dl className="grid grid-cols-2 text-sm md:grid-cols-4 md:divide-x">
          <Fact label={t("term.ead")}>{f.eur(v.exposure.ead)}</Fact>
          <Fact label={t("term.reserve")}>{f.eur(v.exposure.reserveHeld)}</Fact>
          <Fact label={t("term.uncovered")}>{f.eur(v.exposure.uncovered)}</Fact>
          <Fact label={t("credit.cardYear")}>{f.eur((v.metrics.card_sales_90 / 90) * 365)}</Fact>
        </dl>
      </Panel>
      {!open ? <CreditOnRecord r={r!} v={v} p={p} /> : may ? <CreditForm v={v} p={p} /> : <p className="text-sm text-muted-foreground">{t("credit.cannot")}</p>}
    </div>
  );
}
