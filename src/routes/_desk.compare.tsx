import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BandTag, Empty, PageHeader, Panel } from "@/components/desk/bits";
import { TrendChart } from "@/components/desk/TrendChart";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import type { MerchantView } from "@/lib/desk/portfolio";
import { auditQuery, decisionsQuery, portfolioQuery, portfolioTrendQuery, startLoading } from "@/lib/desk/queries";
import { useReviews } from "@/lib/desk/reviews";
import { useDesk } from "@/lib/desk/session";
import { usePortfolioTrends } from "@/lib/desk/trends";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/compare")({
  validateSearch: z.object({ a: z.string().optional(), b: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.compare.title} · ${en.app.name}` }, { name: "description", content: en.compare.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery, auditQuery, portfolioTrendQuery]),
  component: ComparePage,
});

interface Line {
  label: string;
  show: (v: MerchantView) => ReactNode;
  /** A higher number is the riskier one. Left out where neither side is better. */
  risk?: (v: MerchantView) => number;
}

function ComparePage() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const reviews = useReviews(p);
  const trends = usePortfolioTrends(p);
  const pick = (id: string | undefined) => p.merchants.find((v) => v.m.id === id);
  const pair = [pick(search.a), pick(search.b)] as const;
  const names = [...p.merchants].sort((x, y) => x.m.name.localeCompare(y.m.name));

  const groups: Array<{ title: string; lines: Line[] }> = [
    {
      title: t("compare.money"),
      lines: [
        { label: t("term.ead"), show: (v) => f.eur(v.exposure.ead), risk: (v) => v.exposure.ead },
        { label: t("term.reserve"), show: (v) => f.eur(v.exposure.reserveHeld) },
        { label: t("term.uncovered"), show: (v) => f.eur(v.exposure.uncovered), risk: (v) => v.exposure.uncovered },
        { label: t("compare.covered"), show: (v) => (v.exposure.ead > 0 ? f.pct(v.exposure.coveredShare) : "–"), risk: (v) => (v.exposure.ead > 0 ? -v.exposure.coveredShare : -1) },
        { label: t("compare.gap"), show: (v) => f.eur(Math.max(0, v.exposure.targetReserve - v.exposure.reserveHeld)), risk: (v) => Math.max(0, v.exposure.targetReserve - v.exposure.reserveHeld) },
        { label: t("term.expectedLoss"), show: (v) => f.eur(v.exposure.expectedLoss), risk: (v) => v.exposure.expectedLoss },
      ],
    },
    {
      title: t("compare.behaviour"),
      lines: [
        { label: t("compare.points"), show: (v) => (v.score ? `${v.score.total} / 160` : "–"), risk: (v) => v.score?.total ?? 0 },
        { label: t("compare.online"), show: (v) => f.eur(v.inputs.avgDailyOnlineSales30) },
        { label: t("compare.later"), show: (v) => f.pct(v.inputs.shareDeliveredLater), risk: (v) => v.inputs.shareDeliveredLater },
        { label: t("compare.delivery"), show: (v) => f.days(Math.round(v.inputs.avgDaysToDelivery)), risk: (v) => v.inputs.avgDaysToDelivery },
        { label: t("compare.refunds"), show: (v) => (v.inputs.sales30 > 0 ? f.pct(v.inputs.refunds30 / v.inputs.sales30, 1) : "–"), risk: (v) => (v.inputs.sales30 > 0 ? v.inputs.refunds30 / v.inputs.sales30 : 0) },
        { label: t("merchants.col.ratio"), show: (v) => f.pct(v.ratio12, 2), risk: (v) => v.ratio12 },
      ],
    },
    {
      title: t("compare.profile"),
      lines: [
        { label: t("merchants.col.sector"), show: (v) => td(`sector.${v.m.sector}`) },
        { label: t("legalForm.label"), show: (v) => td(`legalForm.${v.m.legal_form}`) },
        { label: t("merchants.col.country"), show: (v) => td(`country.${v.m.country}`) },
        { label: t("compare.since"), show: (v) => f.date(v.m.onboarded_on) },
        { label: t("kyc.label"), show: (v) => td(`kyc.${v.m.kyc_tier}`) },
        { label: t("health.label"), show: (v) => `${v.m.health_score} / 100`, risk: (v) => -v.m.health_score },
        { label: t("reviews.next"), show: (v) => f.date(reviews?.find((x) => x.v.m.id === v.m.id)?.due) },
      ],
    },
  ];

  const chooser = (side: "a" | "b") => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`compare-${side}`}>{t(side === "a" ? "compare.first" : "compare.second")}</Label>
      <Select value={search[side] ?? ""} onValueChange={(id) => navigate({ to: ".", search: (prev) => ({ ...prev, [side]: id }), replace: true })}>
        <SelectTrigger id={`compare-${side}`} className="tap bg-card">
          <SelectValue placeholder={t("compare.choose")} />
        </SelectTrigger>
        <SelectContent>
          {names.map((v) => (
            <SelectItem key={v.m.id} value={v.m.id} disabled={v.m.id === search[side === "a" ? "b" : "a"]}>
              {v.m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
  const [a, b] = pair;
  const lines = a && b ? [trends?.get(a.m.id), trends?.get(b.m.id)] : [];
  const top = Math.max(0, ...lines.flatMap((x) => x?.map((y) => y.exposure) ?? []));
  return (
    <>
      <Link to="/merchants" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← {t("nav.merchants")}
      </Link>
      <div className="mt-2">
        <PageHeader title={t("compare.title")} lead={t("compare.lead")} />
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)]">
        <span className="hidden lg:block" />
        {chooser("a")}
        {chooser("b")}
      </div>
      {!a || !b ? (
        <Panel>
          <Empty>{t("compare.pickTwo")}</Empty>
        </Panel>
      ) : (
        <Panel>
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[25%]" />
                <col />
                <col />
              </colgroup>
              <thead className="border-b">
                <tr>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{t("compare.legend")}</td>
                  {[a, b].map((v) => (
                    <th key={v.m.id} scope="col" className="px-4 py-3 text-base font-semibold">
                      <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="mr-2 underline underline-offset-4">
                        {v.m.name}
                      </Link>
                      <BandTag band={v.band} />
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.title} className="divide-y border-b">
                  <tr>
                    <th colSpan={3} scope="rowgroup" className="bg-muted px-4 py-1.5 text-xs font-semibold">
                      {g.title}
                    </th>
                  </tr>
                  {g.lines.map((l) => {
                    const [x, y] = [l.risk?.(a) ?? 0, l.risk?.(b) ?? 0];
                    return (
                      <tr key={l.label}>
                        <th scope="row" className="px-4 py-2 font-normal text-muted-foreground">
                          {l.label}
                        </th>
                        {([[a, x > y], [b, y > x]] as const).map(([v, worse]) => (
                          <td key={v.m.id} className={cn("num px-4 py-2", worse && "bg-act-soft font-semibold")}>
                            {l.show(v)}
                            {worse ? <span className="sr-only"> ({t("compare.riskier")})</span> : null}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
          {lines[0] && lines[1] ? (
            <div className="grid sm:grid-cols-2 sm:divide-x lg:ml-[25%]">
              {([[a, lines[0]], [b, lines[1]]] as const).map(([v, points]) => (
                <TrendChart key={v.m.id} title={t("compare.trend", { name: v.m.name })} points={points.map((x) => ({ date: x.date, value: x.exposure }))} format={(n) => f.eur(n)} top={top} />
              ))}
            </div>
          ) : null}
        </Panel>
      )}
    </>
  );
}
