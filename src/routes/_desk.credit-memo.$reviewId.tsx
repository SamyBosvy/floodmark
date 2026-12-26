import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ExposureBar, Tag, Missing } from "@/components/desk/bits";
import { CreditChecks, GRADE_LEVEL } from "@/components/desk/Credit";
import { Paper, PaperSection } from "@/components/desk/Paper";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { assess, creditReviews, validUntil } from "@/lib/desk/credit-log";
import { auditQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import { MONEY_FIELDS, creditAuthority } from "@/lib/risk";

export const Route = createFileRoute("/_desk/credit-memo/$reviewId")({
  head: () => ({ meta: [{ title: `${en.credit.memoTitle} · ${en.app.name}` }, { name: "description", content: en.credit.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery]),
  component: CreditMemoPage,
});

/** What the committee reads: the request first, then the merchant, the accounts, what a failure would cost, and the decision. */
function CreditMemoPage() {
  const { reviewId } = Route.useParams();
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const r = creditReviews(audit).find((x) => x.id === reviewId);
  const v = p.merchants.find((x) => x.m.id === r?.merchantId);
  if (!r || !v) {
    return (
      <Missing back={<Link to="/credit">{t("nav.credit")}</Link>}>{t("credit.notFound")}</Missing>
    );
  }
  const g = r.figures;
  const d = r.decision;
  const until = validUntil(r);
  const committee = creditAuthority(g.ead) === "committee";
  const after = Math.max(0, g.ead - r.reserve);
  const max = Math.max(g.ead, r.reserve, g.reserveHeld, 1);
  return (
    <Paper
      file={`Floodmark credit ${v.m.name} ${r.at.slice(0, 10)}`}
      title={t(committee ? "credit.memoCommittee" : "credit.memoTitle")}
      back={
        <Link to="/credit" search={{ m: v.m.id }} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {t("credit.title")}
        </Link>
      }
      corner={
        <>
          <p className="num">{f.date(r.at)}</p>
          <p className="font-semibold">{t(d ? `credit.outcome.${d.outcome}` : "credit.state.waiting")}</p>
        </>
      }
    >
      <div className="mt-4">
        <p className="text-xl font-semibold leading-snug">{t("credit.memoAsk", { name: v.m.name, reserve: f.eur(r.reserve) })}</p>
        <p className="mt-1">
          {td(`sector.${v.m.sector}`)} · {td(`legalForm.${v.m.legal_form}`)} · {td(`country.${v.m.country}`)} · {t("merchant.customerSince", { date: f.date(v.m.onboarded_on) })} · {t(`band.${g.band}`)}
        </p>
      </div>
      <PaperSection title={t("credit.why")}>
        <p>{r.reason}</p>
        {r.reserve < r.standard ? <p className="mt-1.5 font-medium">{t("credit.memoBelow", { standard: f.eur(r.standard), gap: f.eur(r.standard - r.reserve) })}</p> : null}
        {r.conditions.length ? (
          <>
            <p className="mt-2 font-medium">{t("credit.conditions")}</p>
            <ul className="list-disc pl-5">
              {r.conditions.map((c) => (
                <li key={c}>{t(`credit.condition.${c}`)}</li>
              ))}
            </ul>
          </>
        ) : null}
      </PaperSection>
      <PaperSection title={t("credit.memoFail")}>
        <p>{t("credit.memoFailText", { ead: f.eur(g.ead), held: f.eur(g.reserveHeld), lost: f.eur(g.uncovered), reserve: f.eur(r.reserve), after: f.eur(after) })}</p>
        <div className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-xs">
          <span>{t("calc.before")}</span>
          <ExposureBar exposure={g.ead} reserve={g.reserveHeld} max={max} />
          <span>{t("calc.after")}</span>
          <ExposureBar exposure={g.ead} reserve={r.reserve} max={max} />
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{t("memo.barNote")}</p>
      </PaperSection>
      <PaperSection title={t("credit.accounts")}>
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">
              {t("credit.memoBasis", { basis: t(`credit.basis.${r.accounts.basis}`), date: f.date(r.accounts.yearEnd) })}
            </p>
            <table className="mt-1 w-full text-left">
              <tbody className="divide-y">
                {MONEY_FIELDS.map((k) => (
                  <tr key={k}>
                    <td className="py-1">{t(`credit.field.${k}`)}</td>
                    <td className="num py-1 text-right">{f.eur(r.accounts[k])}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-1">{t("credit.cardYear")}</td>
                  <td className="num py-1 text-right">{f.eur(g.cardSalesYear)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              {t("credit.says")} <Tag level={GRADE_LEVEL[r.grade]}>{t(`credit.grade.${r.grade}`)}</Tag>
            </p>
            <CreditChecks result={assess(r.accounts, g)} compact />
          </div>
        </div>
      </PaperSection>
      <div className="mt-5 grid break-inside-avoid gap-4 sm:grid-cols-2 print:grid-cols-2">
        <div className="border-t-2 border-foreground pt-2">
          <p className="text-xs text-muted-foreground">{t("credit.preparedBy")}</p>
          <p className="text-base font-semibold">{r.by}</p>
          <p className="text-xs">{f.dateTime(r.at)}</p>
        </div>
        <div className="border-t-2 border-foreground pt-2">
          <p className="text-xs text-muted-foreground">{t(committee ? "credit.committee" : "credit.decidedBy")}</p>
          {d ? (
            <>
              <p className="text-base font-semibold">{t(`credit.outcome.${d.outcome}`)}</p>
              <p className="text-xs">{t(d.seats.length ? "credit.byCommittee" : "credit.byLead", { name: d.by, date: f.date(d.at), seats: d.seats.map((s) => t(`credit.seat.${s}`)).join(", ") })}</p>
              <p className="mt-1">{d.reason}</p>
              {until ? <p className="mt-1 text-xs">{t("credit.validUntil", { date: f.date(until) })}</p> : null}
            </>
          ) : (
            <p className="text-base font-semibold">{t("credit.state.waiting")}</p>
          )}
        </div>
      </div>
      <footer className="mt-5 border-t pt-2 text-xs text-muted-foreground">
        {t("credit.memoFoot", { date: f.date(g.on) })} {t("app.simulator")}
      </footer>
    </Paper>
  );
}
