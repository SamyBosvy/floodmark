import { useEffect, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, ExposureBar, Logo, Panel } from "@/components/desk/bits";
import { decisionAgeDays, useProposalText } from "@/components/desk/parts";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { memoFigures } from "@/lib/desk/memo";
import { decisionsQuery, draftsQuery, evidenceQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";

export const Route = createFileRoute("/_desk/memo/$decisionId")({
  head: () => ({ meta: [{ title: `${en.memo.title} · ${en.app.name}` }, { name: "description", content: en.memo.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery, evidenceQuery, draftsQuery]),
  component: MemoPage,
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 break-inside-avoid print:mt-4">
      <h2 className="border-b pb-1 text-xs font-semibold uppercase tracking-wide">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/**
 * While the page prints, however that was started: light colours, and the reference as the page title,
 * because the browser names the PDF after it.
 */
function usePrintAs(name: string) {
  useEffect(() => {
    const root = document.documentElement;
    let undo: (() => void) | null = null;
    const before = () => {
      if (undo) return;
      const title = document.title;
      const dark = root.classList.contains("dark");
      document.title = name;
      root.classList.remove("dark");
      undo = () => {
        document.title = title;
        if (dark) root.classList.add("dark");
        undo = null;
      };
    };
    const after = () => undo?.();
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      after();
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [name]);
}

/** One decision on one A4 page: what, why, on which evidence, with what effect, and who proposed and reviewed it. */
function MemoPage() {
  const { decisionId } = Route.useParams();
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const text = useProposalText();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const { data: evidence } = useSuspenseQuery(evidenceQuery(desk.workspaceId));
  const { data: drafts } = useSuspenseQuery(draftsQuery(desk.workspaceId));
  const d = decisions.find((x) => x.id === decisionId);
  const v = p.merchants.find((x) => x.m.id === d?.merchant_id);
  usePrintAs(`Floodmark ${d?.ref ?? ""} ${v?.m.name ?? ""}`.trim());
  if (!d) {
    return (
      <Panel>
        <Empty>{t("memo.notFound")}</Empty>
      </Panel>
    );
  }
  const draft = drafts.find((x) => x.id === d.ai_draft_id);
  const figures = memoFigures(d, v, p.today, p.thresholds);
  const closed = d.status === "Approved" || d.status === "Rejected";
  const age = decisionAgeDays(d, p.today);
  const e = figures?.effect;
  const rows = e
    ? ([
        ["term.ead", e.before.ead, e.after.ead],
        ["term.reserve", e.before.reserveHeld, e.after.reserveHeld],
        ["term.uncovered", e.before.uncovered, e.after.uncovered],
        ["term.expectedLoss", e.before.expectedLoss, e.after.expectedLoss],
        ["term.dailyPayout", e.dailyPayoutBefore, e.dailyPayoutAfter],
      ] as const)
    : [];
  const max = e ? Math.max(e.before.ead, e.after.ead) : 0;

  return (
    <>
      <div className="mx-auto mb-4 flex max-w-[190mm] flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/decisions" search={{ id: d.id, tab: "all" }} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {t("decisions.detail", { ref: d.ref })}
        </Link>
        <Button type="button" className="tap gap-2" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          {t("memo.save")}
        </Button>
      </div>
      <p className="mx-auto mb-4 max-w-[190mm] text-xs text-muted-foreground print:hidden">{t("memo.saveHint")}</p>

      <article className="paper mx-auto max-w-[190mm] border bg-card p-5 text-sm text-foreground sm:p-8 print:max-w-none print:border-0 print:p-0 print:text-[10.5pt]">
        <header className="flex items-start justify-between gap-4 border-b-2 border-foreground pb-3">
          <div className="flex items-center gap-2">
            <Logo />
            <div>
              <p className="text-xs text-muted-foreground">{t("app.company")}</p>
              <h1 className="text-lg font-semibold leading-tight">{t("memo.title")}</h1>
            </div>
          </div>
          <div className="text-right">
            <p className="num font-medium">{d.ref}</p>
            <p className="font-semibold">{t(`decisionStatus.${d.status}`)}</p>
          </div>
        </header>

        <div className="mt-4">
          <p className="text-xl font-semibold leading-snug">{text(d.proposal)}</p>
          {v ? (
            <p className="mt-1">
              <span className="font-medium">{v.m.name}</span> · {td(`sector.${v.m.sector}`)} · {td(`legalForm.${v.m.legal_form}`)} · {t("memo.bandToday", { band: t(`band.${v.band}`) })}
            </p>
          ) : null}
        </div>

        <Section title={t("memo.why")}>
          <p>{d.reason ?? t("decisions.noReason")}</p>
        </Section>

        <Section title={t("memo.effect")}>
          {figures && e ? (
            <>
              <table className="w-full text-left">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 font-medium">{t("memo.figuresOf", { date: f.date(figures.date) })}</th>
                    <th className="py-1 text-right font-medium">{t("calc.before")}</th>
                    <th className="py-1 text-right font-medium">{t(e.buildDays > 0 ? "calc.afterFull" : "calc.after")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map(([k, a, b]) => (
                    <tr key={k}>
                      <td className="py-1">{t(k)}</td>
                      <td className="num py-1 text-right">{f.eur(a)}</td>
                      <td className="num py-1 text-right font-medium">{f.eur(b)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {e.before.ead > 0 ? (
                <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-xs">
                  <span>{t("calc.before")}</span>
                  <ExposureBar exposure={e.before.ead} reserve={e.before.reserveHeld} max={max} />
                  <span>{t("calc.after")}</span>
                  <ExposureBar exposure={e.after.ead} reserve={e.after.reserveHeld} max={max} />
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted-foreground">
                {t("memo.barNote")} {e.buildDays > 0 && Number.isFinite(e.buildDays) ? t("memo.builds", { days: f.days(e.buildDays) }) : null}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">{t(closed ? "memo.noFigures" : "memo.noEffect")}</p>
          )}
        </Section>

        <Section title={t("decisions.evidence")}>
          {d.evidence_ids.length === 0 ? (
            <p>{t("common.none")}</p>
          ) : (
            <ul className="space-y-1.5">
              {d.evidence_ids.map((ref) => {
                const x = evidence.find((y) => y.ref === ref && y.merchant_id === d.merchant_id);
                return (
                  <li key={ref} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                    <span className="num text-xs leading-5">{ref}</span>
                    <span>
                      {x?.text ?? t("ai.unknownCitation")}
                      {x ? <span className="text-muted-foreground"> ({f.date(x.dated_on)})</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {draft ? <p className="mt-2 text-xs text-muted-foreground">{t(draft.status === "accepted" || draft.status === "edited" ? "memo.aiChecked" : "memo.aiUnchecked")}</p> : null}
        </Section>

        <div className="mt-6 grid break-inside-avoid gap-4 sm:grid-cols-2 print:grid-cols-2">
          <div className="border-t-2 border-foreground pt-2">
            <p className="text-xs text-muted-foreground">{t("memo.proposedBy")}</p>
            <p className="text-base font-semibold">{d.maker_name}</p>
            <p className="text-xs">{d.submitted_at ? t("memo.submittedOn", { date: f.dateTime(d.submitted_at) }) : t("memo.notSubmitted")}</p>
          </div>
          <div className="border-t-2 border-foreground pt-2">
            <p className="text-xs text-muted-foreground">{t("memo.reviewedBy")}</p>
            {d.checker_name ? (
              <>
                <p className="text-base font-semibold">{d.checker_name}</p>
                <p className="text-xs">
                  {t(`decisionStatus.${d.status}`)} · {f.dateTime(d.decided_at)}
                </p>
                {d.review_reason ? <p className="mt-1">{d.review_reason}</p> : null}
              </>
            ) : (
              <p className="text-base font-semibold">{t("memo.notReviewed")}</p>
            )}
          </div>
        </div>

        <footer className="mt-6 border-t pt-2 text-xs text-muted-foreground">
          {t("decisions.snapshot", { date: f.date(d.snapshot_date), age: f.days(age) })} · {t("memo.printed", { date: f.date(p.today) })}. {t("app.simulator")}
        </footer>
      </article>
    </>
  );
}
