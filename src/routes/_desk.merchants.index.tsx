import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BandTag, Empty, PageHeader, Tag } from "@/components/desk/bits";
import { Spark } from "@/components/desk/TrendChart";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { auditQuery, decisionsQuery, portfolioQuery, portfolioTrendQuery, startLoading } from "@/lib/desk/queries";
import { NEW_DAYS, SORTS, UNRESERVED_MIN, VIEWS, inView, readSaved, sameSearch, sortMerchants, withSaved, writeSaved, type ListSearch, type SortKey, type View } from "@/lib/desk/merchant-views";
import { needsReview, useReviews } from "@/lib/desk/reviews";
import { useDesk } from "@/lib/desk/session";
import { usePortfolioTrends } from "@/lib/desk/trends";
import { BANDS } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { plainText } from "@/lib/format";
import { downloadText, toCsv } from "@/lib/download";

export const Route = createFileRoute("/_desk/merchants/")({
  validateSearch: z.object({ q: z.string().optional(), band: z.string().optional(), sector: z.string().optional(), status: z.string().optional(), view: z.string().optional(), sort: z.string().optional(), up: z.boolean().optional().catch(undefined) }),
  head: () => ({ meta: [{ title: `${en.merchants.title} · ${en.app.name}` }, { name: "description", content: en.app.description }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, portfolioTrendQuery, decisionsQuery, auditQuery]),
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
  const q = plainText((search.q ?? "").trim());
  const status = search.status ?? "active";
  const reviews = useReviews(p);
  const toReview = new Set(reviews?.filter(needsReview).map((x) => x.v.m.id));
  const view = VIEWS.find((x) => x === search.view);
  const sort: SortKey = search.sort && search.sort in SORTS ? (search.sort as SortKey) : "uncovered";
  const up = search.up ?? false;
  const [picked, setPicked] = useState<string[]>([]);
  const [saved, setSaved] = useState(readSaved);
  const [naming, setNaming] = useState<string | null>(null);
  const filtered = p.merchants
    .filter((v) => (status === "all" ? true : v.m.status === status))
    .filter((v) => !q || plainText(v.m.name).includes(q))
    .filter((v) => !search.band || v.band === search.band)
    .filter((v) => !search.sector || v.m.sector === search.sector)
    .filter((v) => !view || inView(view, v, p, toReview));
  const rows = sortMerchants(filtered, sort, up);
  const set = (patch: ListSearch) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });
  const countOf = (x: View) => p.active.filter((v) => inView(x, v, p, toReview)).length;
  const plain = sameSearch(search, {});
  const keep = (list: typeof saved) => {
    setSaved(list);
    if (!writeSaved(list)) toast.error(t("merchants.views.notKept"));
  };
  const saveView = () => {
    const name = naming?.trim();
    if (!name) return;
    keep(withSaved(saved, { name, search }));
    setNaming(null);
  };
  /** A first click puts the largest first, or the names from A; a second click turns the order round. */
  const sortBy = (key: SortKey) => {
    const nextUp = key === sort ? !up : key === "name";
    set({ sort: key === "uncovered" ? undefined : key, up: nextUp || undefined });
  };
  const pick = (id: string) => setPicked((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id].slice(-2)));
  const pickedNames = picked.map((id) => p.merchants.find((v) => v.m.id === id)?.m.name ?? "");
  const exportCsv = () =>
    downloadText(
      `floodmark-merchants-${p.today}.csv`,
      toCsv(
        ["merchant", "sector", "country", "legal_form", "status", "band", "points", "exposure_eur", "reserve_eur", "uncovered_eur", "target_reserve_eur", "expected_loss_eur", "dispute_ratio_12m", "customer_since", "next_review"],
        rows.map((v) => [v.m.name, v.m.sector, v.m.country, v.m.legal_form, v.m.status, v.band, v.score?.total, ...[v.exposure.ead, v.exposure.reserveHeld, v.exposure.uncovered, v.exposure.targetReserve, v.exposure.expectedLoss].map((n) => Math.round(n * 100) / 100), Math.round(v.ratio12 * 1e6) / 1e6, v.m.onboarded_on, reviews?.find((x) => x.v.m.id === v.m.id)?.due]),
      ),
      "text/csv",
    );
  const head = (key: SortKey, label: string, className: string) => (
    <th key={key} className={cn("px-3 py-2 font-medium", className)} aria-sort={sort === key ? (up ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => sortBy(key)} className={cn("inline-flex items-center gap-1 uppercase tracking-wide underline-offset-4 hover:underline", sort === key && "font-semibold text-foreground")}>
        {label}
        {sort === key ? up ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" /> : null}
      </button>
    </th>
  );
  const chip = (on: boolean) => cn("tap inline-flex items-center gap-1.5 border px-3 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent");

  return (
    <>
      <PageHeader title={t("merchants.title")} lead={t("merchants.count", { n: rows.length })}
        actions={
          <Button type="button" variant="outline" className="tap" disabled={rows.length === 0} onClick={exportCsv}>
            {t("common.exportCsv")}
          </Button>
        }
      />
      <div role="group" aria-label={t("merchants.views.title")} className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={plain} onClick={() => navigate({ to: ".", search: {}, replace: true })} className={chip(plain)}>
          {t("merchants.views.all")}
        </button>
        {VIEWS.map((x) => (
          <button key={x} type="button" aria-pressed={view === x} title={t(`merchants.views.${x}Hint`, { amount: f.eur(UNRESERVED_MIN), days: f.days(NEW_DAYS) })} onClick={() => navigate({ to: ".", search: view === x ? {} : { view: x }, replace: true })} className={chip(view === x)}>
            {t(`merchants.views.${x}`, { amount: f.eur(UNRESERVED_MIN), days: f.days(NEW_DAYS) })} <span className="num text-xs font-normal">{countOf(x)}</span>
          </button>
        ))}
        {saved.map((x) => {
          const on = sameSearch(search, x.search);
          return (
            <span key={x.name} className={cn(chip(on), "gap-0 pr-0")}>
              <button type="button" aria-pressed={on} onClick={() => navigate({ to: ".", search: x.search, replace: true })}>
                {x.name}
              </button>
              <button type="button" className="tap px-2" aria-label={t("merchants.views.remove", { name: x.name })} onClick={() => keep(saved.filter((y) => y.name !== x.name))}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          );
        })}
        {naming !== null ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveView();
            }}
          >
            <Input autoFocus value={naming} maxLength={40} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} aria-label={t("merchants.views.name")} placeholder={t("merchants.views.name")} className="tap w-52 bg-card" />
            <Button type="submit" className="tap" disabled={!naming.trim()}>
              {t("merchants.views.save")}
            </Button>
          </form>
        ) : !plain && !saved.some((x) => sameSearch(search, x.search)) ? (
          <button type="button" onClick={() => setNaming("")} className="tap px-2 text-sm font-medium text-primary underline underline-offset-4">
            {t("merchants.views.add")}
          </button>
        ) : null}
      </div>
      <div className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_14rem_10rem]">
        <Input value={search.q ?? ""} onChange={(e) => set({ q: e.target.value || undefined })} placeholder={t("merchants.searchPlaceholder")} aria-label={t("merchants.searchPlaceholder")} className="tap bg-card" />
        <Select value={search.band ?? "all"} onValueChange={(v) => set({ band: v === "all" ? undefined : v })}>
          <SelectTrigger className="tap bg-card" aria-label={t("merchants.filterBand")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("merchants.filterBand")}{f.colon}{t("common.all")}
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
              {t("merchants.filterSector")}{f.colon}{t("common.all")}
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
              {t("merchants.filterStatus")}{f.colon}{t("common.all")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="overflow-x-auto border bg-card lg:overflow-visible">
        <table className="w-full text-left text-sm">
          <thead className={cn("border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground lg:sticky lg:z-10", desk.mode === "demo" ? "lg:top-7" : "lg:top-0")}>
            <tr>
              <th className="hidden w-10 py-2 pl-3 md:table-cell">
                <span className="sr-only">{t("compare.title")}</span>
              </th>
              {head("name", t("merchants.col.name"), "")}
              <th className="hidden px-3 py-2 font-medium lg:table-cell">{t("merchants.col.sector")}</th>
              <th className="hidden px-3 py-2 font-medium 2xl:table-cell">{t("merchants.col.country")}</th>
              {head("band", t("merchants.col.band"), "")}
              {head("exposure", t("merchants.col.exposure"), "hidden text-right md:table-cell")}
              {trends ? <th className="hidden px-3 py-2 font-medium lg:table-cell">{t("trend.column")}</th> : null}
              {head("reserve", t("merchants.col.reserve"), "hidden text-right md:table-cell")}
              {head("uncovered", t("merchants.col.uncovered"), "text-right")}
              {head("loss", t("merchants.col.loss"), "hidden text-right xl:table-cell")}
              {head("ratio", t("merchants.col.ratio"), "hidden text-right xl:table-cell")}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((v) => (
              <tr key={v.m.id} className={cn("hover:bg-accent/50", picked.includes(v.m.id) && "bg-accent")}>
                <td className="hidden py-0 pl-3 md:table-cell">
                  <Checkbox checked={picked.includes(v.m.id)} onCheckedChange={() => pick(v.m.id)} aria-label={t("compare.pick", { name: v.m.name })} />
                </td>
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
      {picked.length ? (
        <div className="sticky bottom-4 z-20 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-3 border-2 border-primary bg-card px-4 py-2 text-sm shadow-lg">
          <span className="font-medium">{picked.length === 2 ? t("compare.versus", { a: pickedNames[0] ?? "", b: pickedNames[1] ?? "" }) : t("compare.oneMore", { a: pickedNames[0] ?? "" })}</span>
          {picked.length === 2 ? (
            <Button asChild size="sm" className="tap">
              <Link to="/compare" search={{ a: picked[0], b: picked[1] }}>
                {t("compare.go")}
              </Link>
            </Button>
          ) : null}
          <button type="button" onClick={() => setPicked([])} className="tap px-2 underline underline-offset-4">
            {t("compare.clear")}
          </button>
        </div>
      ) : null}
    </>
  );
}
