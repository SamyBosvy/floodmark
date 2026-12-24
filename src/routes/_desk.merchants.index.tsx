import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BandTag, Empty, PageHeader, Tag } from "@/components/desk/bits";
import { Spark } from "@/components/desk/TrendChart";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import { usePortfolioTrends } from "@/lib/desk/trends";
import { BANDS } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/merchants/")({
  validateSearch: z.object({ q: z.string().optional(), band: z.string().optional(), sector: z.string().optional(), status: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.merchants.title} · ${en.app.name}` }, { name: "description", content: en.app.description }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: MerchantsPage,
});

const SECTORS = ["restaurants", "retail", "travel", "events", "furniture", "online_courses", "subscriptions", "electronics", "trades"] as const;

function MerchantsPage() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const trends = usePortfolioTrends(p);
  const q = (search.q ?? "").trim().toLowerCase();
  const status = search.status ?? "active";
  const rows = p.merchants
    .filter((v) => (status === "all" ? true : v.m.status === status))
    .filter((v) => !q || v.m.name.toLowerCase().includes(q))
    .filter((v) => !search.band || v.band === search.band)
    .filter((v) => !search.sector || v.m.sector === search.sector)
    .sort((a, b) => b.exposure.uncovered - a.exposure.uncovered || a.m.name.localeCompare(b.m.name));
  const set = (patch: Record<string, string | undefined>) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  return (
    <>
      <PageHeader title={t("merchants.title")} lead={t("merchants.count", { n: rows.length })} />
      <div className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_14rem_10rem]">
        <Input value={search.q ?? ""} onChange={(e) => set({ q: e.target.value || undefined })} placeholder={t("merchants.searchPlaceholder")} aria-label={t("merchants.searchPlaceholder")} className="tap bg-card" />
        <Select value={search.band ?? "all"} onValueChange={(v) => set({ band: v === "all" ? undefined : v })}>
          <SelectTrigger className="tap bg-card" aria-label={t("merchants.filterBand")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("merchants.filterBand")}: {t("common.all")}
            </SelectItem>
            {BANDS.map((b) => (
              <SelectItem key={b} value={b}>
                {t(`band.${b}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={search.sector ?? "all"} onValueChange={(v) => set({ sector: v === "all" ? undefined : v })}>
          <SelectTrigger className="tap bg-card" aria-label={t("merchants.filterSector")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("merchants.filterSector")}: {t("common.all")}
            </SelectItem>
            {SECTORS.map((s) => (
              <SelectItem key={s} value={s}>
                {t(`sector.${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => set({ status: v === "active" ? undefined : v })}>
          <SelectTrigger className="tap bg-card" aria-label={t("merchants.filterStatus")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">{t("merchantStatus.active")}</SelectItem>
            <SelectItem value="failed">{t("merchantStatus.failed")}</SelectItem>
            <SelectItem value="closed">{t("merchantStatus.closed")}</SelectItem>
            <SelectItem value="all">
              {t("merchants.filterStatus")}: {t("common.all")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="overflow-x-auto border bg-card lg:overflow-visible">
        <table className="w-full text-left text-sm">
          <thead className={cn("border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground lg:sticky lg:z-10", desk.mode === "demo" ? "lg:top-7" : "lg:top-0")}>
            <tr>
              <th className="px-3 py-2 font-medium">{t("merchants.col.name")}</th>
              <th className="hidden px-3 py-2 font-medium lg:table-cell">{t("merchants.col.sector")}</th>
              <th className="hidden px-3 py-2 font-medium 2xl:table-cell">{t("merchants.col.country")}</th>
              <th className="px-3 py-2 font-medium">{t("merchants.col.band")}</th>
              <th className="hidden px-3 py-2 text-right font-medium md:table-cell">{t("merchants.col.exposure")}</th>
              {trends ? <th className="hidden px-3 py-2 font-medium lg:table-cell">{t("trend.column")}</th> : null}
              <th className="hidden px-3 py-2 text-right font-medium md:table-cell">{t("merchants.col.reserve")}</th>
              <th className="px-3 py-2 text-right font-medium">{t("merchants.col.uncovered")}</th>
              <th className="hidden px-3 py-2 text-right font-medium xl:table-cell">{t("merchants.col.loss")}</th>
              <th className="hidden px-3 py-2 text-right font-medium xl:table-cell">{t("merchants.col.ratio")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((v) => (
              <tr key={v.m.id} className="hover:bg-accent/50">
                <td className="px-3 py-0">
                  <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }} className="tap flex flex-col justify-center py-1.5 font-medium underline-offset-4 hover:underline">
                    <span>{v.m.name}</span>
                    <span className="text-xs font-normal text-muted-foreground lg:hidden">
                      {td(`sector.${v.m.sector}`)} · {td(`legalForm.${v.m.legal_form}`)}
                    </span>
                  </Link>
                </td>
                <td className="hidden px-3 py-2 lg:table-cell">
                  {td(`sector.${v.m.sector}`)}
                  <span className="block text-xs text-muted-foreground 2xl:ml-2 2xl:inline">{td(`legalForm.${v.m.legal_form}`)}</span>
                </td>
                <td className="hidden px-3 py-2 2xl:table-cell">{td(`country.${v.m.country}`)}</td>
                <td className="px-3 py-2">
                  <BandTag band={v.band} />
                  {v.m.status !== "active" ? <Tag className="ml-1">{td(`merchantStatus.${v.m.status}`)}</Tag> : null}
                </td>
                <td className="num hidden px-3 py-2 text-right md:table-cell">{f.eur(v.exposure.ead)}</td>
                {trends ? <td className="hidden px-3 py-2 lg:table-cell">{trends.has(v.m.id) ? <Spark values={(trends.get(v.m.id) ?? []).map((x) => x.exposure)} /> : null}</td> : null}
                <td className="num hidden px-3 py-2 text-right md:table-cell">{f.eur(v.exposure.reserveHeld)}</td>
                <td className="num px-3 py-2 text-right font-medium">{f.eur(v.exposure.uncovered)}</td>
                <td className="num hidden px-3 py-2 text-right xl:table-cell">{f.eur(v.exposure.expectedLoss)}</td>
                <td className="num hidden px-3 py-2 text-right xl:table-cell">{f.pct(v.ratio12, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <Empty>{t("common.noRows")}</Empty> : null}
      </div>
    </>
  );
}
