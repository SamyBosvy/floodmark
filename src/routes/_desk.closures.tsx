import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { BandTag, Empty, PageHeader, Panel, Tag } from "@/components/desk/bits";
import { ClosureFile, ClosureForm } from "@/components/desk/Closure";
import { MerchantSelect } from "@/components/desk/MerchantSelect";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { closuresOf, isOver, openDisputeValue, stageOf, withReserveOf } from "@/lib/desk/closure-log";
import { auditQuery, disputesQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk } from "@/lib/desk/session";
import { CLOSURE_RULES } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/closures")({
  validateSearch: z.object({ m: z.string().optional(), c: z.string().optional(), on: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.closure.title} · ${en.app.name}` }, { name: "description", content: en.closure.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery, disputesQuery]),
  component: ClosuresPage,
});

const SOURCES = [
  { name: "PSD2, art. 55, 101", url: "https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32015L2366" },
  { name: "Visa, dispute condition 13.1", url: "https://usa.visa.com/dam/VCOM/global/support-legal/documents/updates-and-clarifications-to-dispute-rule-language.pdf" },
  { name: "Mastercard, MATCH Pro", url: "https://developer.mastercard.com/match/documentation/" },
  { name: "Stripe, MATCH codes", url: "https://docs.stripe.com/disputes/match" },
];

function ClosuresPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const ws = desk.workspaceId;
  const { data: p } = useSuspenseQuery(portfolioQuery(ws));
  const { data: audit } = useSuspenseQuery(auditQuery(ws));
  const { data: disputes } = useSuspenseQuery(disputesQuery(ws));
  const demo = desk.mode === "demo";
  const today = demo && search.on && /^\d{4}-\d{2}-\d{2}$/.test(search.on) && search.on > p.today ? search.on : p.today;
  const views = new Map(p.merchants.map((v) => [v.m.id, v]));
  const rows = closuresOf(audit).flatMap((planned) => {
    const v = views.get(planned.merchantId);
    if (!v) return [];
    const c = withReserveOf(planned, v, today);
    const open = openDisputeValue(disputes, c.merchantId);
    return [{ c, v, open, stage: stageOf(c, v, today, open) }];
  });
  const running = rows.filter((x) => !isOver(x.stage));
  const busy = new Set(running.map((x) => x.v.m.id));
  const free = p.active.filter((v) => !busy.has(v.m.id)).sort((a, b) => b.exposure.uncovered - a.exposure.uncovered);
  const selected = rows.find((x) => x.c.id === search.c) ?? (search.m ? running.find((x) => x.v.m.id === search.m) : running[0]);
  const planning = selected ? undefined : (free.find((v) => v.m.id === search.m) ?? free[0]);
  return (
    <>
      <PageHeader title={t("closure.title")} lead={t("closure.lead")} />
      {today !== p.today ? (
        <p role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-watch bg-watch-soft px-4 py-2 text-sm">
          {t("closure.pretend", { date: f.date(today) })}
          <button type="button" className="font-medium underline underline-offset-4" onClick={() => navigate({ to: ".", search: (prev) => ({ ...prev, on: undefined }), replace: true })}>
            {t("closure.backToday")}
          </button>
        </p>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)] 2xl:grid-cols-[23rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel title={t("closure.list")}>
            {rows.length === 0 ? <Empty>{t("closure.empty")}</Empty> : null}
            <ul className="divide-y">
              {rows.map(({ c, v, stage }) => (
                <li key={c.id}>
                  <button type="button" aria-current={c.id === selected?.c.id ? "true" : undefined} onClick={() => navigate({ to: ".", search: (prev) => ({ on: prev.on, c: c.id }), replace: true, resetScroll: false })} className={cn("w-full space-y-1.5 px-4 py-2.5 text-left text-sm hover:bg-accent", c.id === selected?.c.id && "bg-accent")}>
                    <span className="block font-medium">{v.m.name}</span>
                    <Tag level={stage === "finished" ? "safe" : stage === "stopped" ? "neutral" : "watch"}>{t(`closure.stage.${stage}`)}</Tag>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          {can.propose ? (
            <Panel title={t("closure.newTitle")}>
              <div className="space-y-2 px-4 py-4">
                <MerchantSelect merchants={free} value={planning?.m.id ?? ""} placeholder={t("closure.choose")} onChange={(m) => navigate({ to: ".", search: (prev) => ({ on: prev.on, m }), replace: true, resetScroll: false })} />
                {planning ? (
                  <p className="text-sm">
                    <BandTag band={planning.band} /> {t("closure.uncovered", { amount: f.eur(planning.exposure.uncovered) })}
                  </p>
                ) : null}
              </div>
            </Panel>
          ) : null}
        </div>
        <div className="min-w-0">
          {selected ? (
            <>
              <h2 className="mb-3 text-lg font-semibold">{selected.v.m.name}</h2>
              <ClosureFile key={`${selected.c.id}-${selected.stage}`} c={selected.c} v={selected.v} today={today} openDisputes={selected.open} jump={demo ? (on) => navigate({ to: ".", search: { c: selected.c.id, on }, replace: true, resetScroll: false }) : undefined} />
            </>
          ) : planning && can.propose ? (
            <>
              <h2 className="mb-3 text-lg font-semibold">{planning.m.name}</h2>
              <ClosureForm key={planning.m.id} v={planning} today={today} disputes={disputes} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("closure.cannot")}</p>
          )}
        </div>
      </div>
      <Panel title={t("closure.rulesTitle")} className="mt-6">
        <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
          <li>{t("closure.rule.notice", { n: CLOSURE_RULES.noticeMonths })}</li>
          <li>{t("closure.rule.dispute", { days: CLOSURE_RULES.disputeDays, max: CLOSURE_RULES.disputeDaysMax })}</li>
          <li>{t("closure.rule.match", { days: CLOSURE_RULES.matchDays })}</li>
          <li>{t("closure.rule.complaint", { days: CLOSURE_RULES.complaintBusinessDays })}</li>
          <li>{t("closure.rule.release")}</li>
          <li>
            {t("closure.sources")}{" "}
            {SOURCES.map((s, i) => (
              <span key={s.url}>
                {i ? ", " : ""}
                <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                  {s.name}
                </a>
              </span>
            ))}
            .
          </li>
        </ul>
      </Panel>
    </>
  );
}
