import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Empty, PageLoading, Missing } from "@/components/desk/bits";
import { Paper, PaperSection } from "@/components/desk/Paper";
import { translate, useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, disputesQuery, merchantYearQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { merchantDisputes, plansOf } from "@/lib/desk/remediation-log";
import { useDesk } from "@/lib/desk/session";
import { monthName, pct } from "@/lib/format";
import { CLEAN_MONTHS, PLAN_SCHEMES, allowedEvents, monthFigures, nextMonth, targetOf } from "@/lib/risk";

export const Route = createFileRoute("/_desk/plan-letter/$planId")({
  head: () => ({ meta: [{ title: `${en.plan.title} · ${en.app.name}` }, { name: "description", content: en.plan.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery, disputesQuery]),
  component: PlanLetterPage,
});

/** The plan as the merchant gets it: where they stand, what they do by when, and what each month has to look like. */
function PlanLetterPage() {
  const { planId } = Route.useParams();
  const desk = useDesk();
  const { t: ui } = useI18n();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const { data: disputes } = useSuspenseQuery(disputesQuery(desk.workspaceId));
  const plan = plansOf(audit).find((x) => x.id === planId);
  const v = p.merchants.find((x) => x.m.id === plan?.merchantId);
  const year = useQuery({ ...merchantYearQuery(v?.m.id ?? "", p.today), enabled: Boolean(v) });
  if (!plan || !v) {
    return (
      <Missing back={<Link to="/plans">{ui("nav.plans")}</Link>}>{ui("plan.notFound")}</Missing>
    );
  }
  if (!year.data) return year.isError ? <Empty>{ui("common.loadFailed")}</Empty> : <PageLoading />;
  const { lang } = plan;
  const t = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const date = (iso: string) => new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-IE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const before = monthFigures(year.data, merchantDisputes(disputes, v.m.id), nextMonth(plan.first, -1));
  const lastFull = monthFigures(year.data, merchantDisputes(disputes, v.m.id), nextMonth(plan.first, -2));
  return (
    <Paper
      file={`Floodmark ${t("plan.letter.name")} ${v.m.name}`}
      title={t("plan.letter.name")}
      back={
        <Link to="/plans" search={{ p: plan.id }} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {ui("plan.title")}
        </Link>
      }
      corner={<p className="num">{date(plan.on)}</p>}
    >
      <div lang={lang}>
        <p className="mt-4 font-medium">{v.m.name}</p>
        <p className="mt-2 text-lg font-semibold leading-snug">{t("plan.letter.subject")}</p>
        <p className="mt-2">{t("plan.letter.intro", { visa: pct(plan.start.visa, lang, 1), mastercard: pct(plan.start.mastercard, lang, 1), line: pct(p.thresholds.nwWatch, lang, 2) })}</p>
        <PaperSection title={t("plan.letter.why")}>
          <p>{t("plan.letter.causes", { list: plan.causes.map((c) => t(`disputeReason.${c}`).toLowerCase()).join(", ") })}</p>
        </PaperSection>
        <PaperSection title={t("plan.letter.do")}>
          <table className="w-full text-left">
            <tbody className="divide-y">
              {plan.measures.map((m) => (
                <tr key={m.key} className="align-top">
                  <td className="py-1.5 pr-4">
                    {t(`plan.measure.${m.key}`)}
                    <span className="block text-xs text-muted-foreground">{t(`plan.effect.${m.key}`)}</span>
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right">{t("plan.letter.by", { date: date(m.due) })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PaperSection>
        <PaperSection title={t("plan.letter.targets")}>
          <table className="w-full text-left">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">{t("plan.month")}</th>
                {PLAN_SCHEMES.map((s) => (
                  <th key={s} className="py-1 text-right font-medium">
                    {t(`network.${s}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {Array.from({ length: plan.length }, (_, i) => i + 1).map((n) => (
                <tr key={n}>
                  <td className="py-1.5">{monthName(`${nextMonth(plan.first, n - 1)}-01`, lang)}</td>
                  {PLAN_SCHEMES.map((s) => {
                    const target = targetOf(plan.start[s], n, plan.length, p.thresholds);
                    return (
                      <td key={s} className="py-1.5 text-right">
                        {t("plan.below", { x: pct(target, lang, 2) })} <span className="text-xs text-muted-foreground">({t("plan.atMost", { n: allowedEvents(target, Math.max(before[s].payments, lastFull[s].payments), p.thresholds) })})</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-xs text-muted-foreground">{t("plan.letter.count")}</p>
        </PaperSection>
        <PaperSection title={t("plan.letter.then")}>
          <ul className="list-disc space-y-1 pl-5">
            <li>{t("plan.letter.good", { n: CLEAN_MONTHS })}</li>
            <li>{t("plan.letter.bad")}</li>
            <li>{t("plan.letter.help")}</li>
          </ul>
        </PaperSection>
        <p className="mt-5 font-medium">{t("closure.letter.sign")}</p>
        <footer className="mt-5 border-t pt-2 text-xs text-muted-foreground">{t("app.simulator")}</footer>
      </div>
    </Paper>
  );
}
