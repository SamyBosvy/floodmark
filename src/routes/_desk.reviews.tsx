import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BandTag, Empty, PageHeader, PageLoading, Panel, Tag } from "@/components/desk/bits";
import { useTriggerText } from "@/components/desk/ReviewText";
import { useDesktop } from "@/hooks/use-desktop";
import { useFmt } from "@/hooks/use-fmt";
import { useRowKeys } from "@/hooks/use-row-keys";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { useDeskFn } from "@/lib/desk/actions";
import { auditQuery, decisionsQuery, portfolioQuery, portfolioTrendQuery, startLoading } from "@/lib/desk/queries";
import { needsReview, useReviews, type Review } from "@/lib/desk/reviews";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import { addDays } from "@/lib/format";
import { BANDS, REVIEW_DAYS, REVIEW_TRIGGERS, latestReview, monthGrid, shiftMonth } from "@/lib/risk";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/reviews")({
  validateSearch: z.object({ m: z.string().optional(), day: z.string().optional(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined) }),
  head: () => ({ meta: [{ title: `${en.reviews.title} · ${en.app.name}` }, { name: "description", content: en.reviews.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, decisionsQuery, auditQuery, portfolioTrendQuery]),
  component: ReviewsPage,
});

function ReviewsPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const reviews = useReviews(p);
  const desktop = useDesktop();

  const now = reviews?.filter(needsReview) ?? [];
  const day = search.day;
  const rows = day ? (reviews ?? []).filter((r) => (day === p.today ? needsReview(r) : r.due === day)) : now;
  const selected = reviews?.find((r) => r.v.m.id === search.m) ?? (desktop ? rows[0] : undefined);
  const open = (id: string | undefined) => navigate({ to: ".", search: (prev) => ({ ...prev, m: id }), replace: true, resetScroll: false });
  useRowKeys(rows.map((r) => r.v.m.id), selected?.v.m.id, open);
  if (!reviews) return <PageLoading />;

  const within = (days: number) => reviews.filter((r) => r.state === "planned" && r.due <= addDays(p.today, days)).length;
  return (
    <>
      <PageHeader title={t("reviews.title")} lead={t("reviews.lead")} />
      <p className="mb-4 text-sm">
        <span className="font-medium">{t("reviews.summaryNow", { n: now.length })}</span> {t("reviews.summaryNext", { week: within(7), month: within(30) })}
      </p>
      <div className="grid items-start gap-6 lg:grid-cols-2 xl:grid-cols-[34rem_minmax(0,1fr)] 2xl:grid-cols-[42rem_minmax(0,1fr)]">
        <div className={cn("min-w-0 space-y-6", search.m && "hidden lg:block")}>
          <Calendar reviews={reviews} today={p.today} month={search.month ?? p.today.slice(0, 7)} day={day} onMonth={(month) => navigate({ to: ".", search: (prev) => ({ ...prev, month }), replace: true, resetScroll: false })} onDay={(d) => navigate({ to: ".", search: (prev) => ({ ...prev, day: d === day ? undefined : d, m: undefined }), replace: true, resetScroll: false })} />
          <Panel
            title={day && day !== p.today ? t("reviews.onDay", { date: f.date(day) }) : t("reviews.nowTitle")}
            hint={t("reviews.found", { n: rows.length })}
            actions={
              day ? (
                <button type="button" className="text-sm font-medium text-primary underline underline-offset-4" onClick={() => navigate({ to: ".", search: { month: search.month }, replace: true, resetScroll: false })}>
                  {t("reviews.backToNow")}
                </button>
              ) : undefined
            }
          >
            {rows.length === 0 ? (
              <Empty>{t(day ? "reviews.noneOnDay" : "reviews.noneNow")}</Empty>
            ) : (
              <ul className="divide-y">
                {rows.map((r) => (
                  <li key={r.v.m.id} data-row={r.v.m.id}>
                    <ReviewRow r={r} active={selected?.v.m.id === r.v.m.id} onOpen={() => open(r.v.m.id)} today={p.today} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className={cn("min-w-0 space-y-6 lg:sticky", desk.mode === "demo" ? "lg:top-11" : "lg:top-4")}>
          {selected ? (
            <>
              <button type="button" onClick={() => open(undefined)} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline lg:hidden">
                ← {t("reviews.title")}
              </button>
              <ReviewDetail key={selected.v.m.id} r={selected} today={p.today} onDone={() => open(undefined)} />
            </>
          ) : null}
          <Panel title={t("reviews.rulesTitle")} hint={t("reviews.rulesHint")} className={cn(!selected && "hidden lg:block")}>
            <dl className="grid grid-cols-5 divide-x border-b text-center text-sm">
              {BANDS.map((b) => (
                <div key={b} className="px-2 py-3">
                  <dt className="text-xs text-muted-foreground">{t(`band.${b}`)}</dt>
                  <dd className="mt-0.5 font-medium">{f.days(REVIEW_DAYS[b])}</dd>
                </div>
              ))}
            </dl>
            <ul className="list-disc space-y-1 px-4 py-3 pl-8 text-sm">
              <li>{t("reviews.rule.sales", { times: REVIEW_TRIGGERS.salesJump, min: f.eur(REVIEW_TRIGGERS.salesMin) })}</li>
              <li>{t("reviews.rule.refund", { rate: f.pct(REVIEW_TRIGGERS.refundRate), times: f.num(REVIEW_TRIGGERS.refundRise, 1) })}</li>
              <li>{t("reviews.rule.delivery", { days: f.days(REVIEW_TRIGGERS.deliveryDays), share: f.pct(REVIEW_TRIGGERS.deliveryRise - 1) })}</li>
              <li>{t("reviews.rule.first")}</li>
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}

function StateTag({ r, today }: { r: Review; today: string }) {
  const { t } = useI18n();
  const f = useFmt();
  if (r.state === "overdue") return <Tag level="act">{t("reviews.overdue", { when: f.rel(r.due, today) })}</Tag>;
  if (r.triggers.length) return <Tag level="act">{t("reviews.triggered")}</Tag>;
  return <Tag level={r.state === "now" ? "watch" : "neutral"}>{r.state === "now" ? t("reviews.dueToday") : t("reviews.due", { when: f.rel(r.due, today) })}</Tag>;
}

function ReviewRow({ r, active, onOpen, today }: { r: Review; active: boolean; onOpen: () => void; today: string }) {
  const { t, td } = useI18n();
  const f = useFmt();
  const text = useTriggerText();
  return (
    <button type="button" onClick={onOpen} aria-current={active ? "true" : undefined} className={cn("block w-full border-l-2 border-transparent px-4 py-2.5 text-left hover:bg-accent", active && "border-primary bg-accent")}>
      <span className="flex items-baseline justify-between gap-3 text-sm font-medium">
        <span className="min-w-0">
          {r.v.m.name} <BandTag band={r.v.band} />
        </span>
        <span className="num shrink-0">{f.eur(r.v.exposure.uncovered)}</span>
      </span>
      <span className="mt-1 flex items-start justify-between gap-3">
        <span className="min-w-0 text-xs text-muted-foreground">
          {r.triggers.length ? r.triggers.map((x) => <span key={x.kind} className="block">{text(x)}</span>) : r.last ? t("reviews.lastOn", { date: f.date(r.last) }) : td(`sector.${r.v.m.sector}`)}
          {r.waiting ? <span className="block">{t("reviews.waiting", { ref: r.waiting.ref })}</span> : null}
        </span>
        <StateTag r={r} today={today} />
      </span>
    </button>
  );
}

function Calendar({ reviews, today, month, day, onMonth, onDay }: { reviews: Review[]; today: string; month: string; day: string | undefined; onMonth: (m: string | undefined) => void; onDay: (d: string) => void }) {
  const { t, locale } = useI18n();
  const f = useFmt();
  const days = monthGrid(month);
  const by = new Map<string, Review[]>();
  // What is overdue or triggered is work for today, whatever date it had.
  for (const r of reviews) {
    const at = needsReview(r) ? today : r.due;
    by.set(at, [...(by.get(at) ?? []), r]);
  }
  const names = days.slice(0, 7).map((d) => new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-IE", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)));
  const arrow = "tap flex w-11 items-center justify-center border hover:bg-accent disabled:opacity-40";
  return (
    <Panel
      title={f.month(`${month}-01`)}
      actions={
        <div className="flex gap-1">
          <button type="button" className={arrow} aria-label={t("reviews.prevMonth")} disabled={month <= today.slice(0, 7)} onClick={() => onMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button type="button" className={arrow} aria-label={t("reviews.nextMonth")} onClick={() => onMonth(shiftMonth(month, 1))}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-7 border-b text-center text-xs text-muted-foreground" aria-hidden="true">
        {names.map((n) => (
          <span key={n} className="py-1.5">
            {n}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0">
        {days.map((d) => {
          const list = by.get(d) ?? [];
          const outside = d.slice(0, 7) !== month;
          return (
            <button
              key={d}
              type="button"
              disabled={list.length === 0}
              aria-pressed={d === day}
              aria-label={t("reviews.dayLabel", { date: f.date(d), n: list.length })}
              onClick={() => onDay(d)}
              className={cn("flex min-h-16 flex-col items-stretch gap-0.5 border-b border-r p-1 text-left align-top enabled:hover:bg-accent", outside && "bg-muted/50 text-muted-foreground", d === day && "bg-accent outline outline-2 -outline-offset-2 outline-primary")}
            >
              <span className={cn("num text-xs", d === today && "w-fit bg-primary px-1 font-semibold text-primary-foreground")}>{Number(d.slice(8))}</span>
              {list.length ? (
                <span className={cn("block border px-1 text-[11px] leading-snug", d === today ? "border-act bg-act-soft font-medium text-act" : "border-border bg-card text-foreground")}>
                  <span className="block truncate">{list.length === 1 ? list[0]!.v.m.name : t("reviews.inDay", { n: list.length })}</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

function ReviewDetail({ r, today, onDone }: { r: Review; today: string; onDone: () => void }) {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const text = useTriggerText();
  const act = useDeskAction();
  const record = useDeskFn("recordReview");
  const { v } = r;
  const latest = latestReview(v.band, today);
  const [note, setNote] = useState("");
  const [next, setNext] = useState(latest);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const done = await act(() => record({ data: { merchantId: v.m.id, note, nextOn: next } }), { success: t("reviews.saved", { name: v.m.name, date: f.date(next) }) });
    setBusy(false);
    if (done) onDone();
  };
  const facts = [
    [t("term.uncovered"), f.eur(v.exposure.uncovered)],
    [t("term.reserve"), f.eur(v.exposure.reserveHeld)],
    [t("term.targetReserve"), f.eur(v.exposure.targetReserve)],
    [t("merchants.col.ratio"), f.pct(v.ratio12, 2)],
  ] as const;
  return (
    <Panel title={v.m.name} hint={`${td(`sector.${v.m.sector}`)} · ${t("reviews.every", { days: f.days(r.every) })} · ${r.last ? t("reviews.lastOn", { date: f.date(r.last) }) : t("reviews.noRecord")}`} actions={<StateTag r={r} today={today} />}>
      <dl className="grid grid-cols-2 divide-x border-b text-sm xl:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="num mt-0.5 font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-5 px-4 py-4">
        {r.triggers.length ? (
          <section className="border-l-2 border-act bg-act-soft px-3 py-2 text-sm">
            <h3 className="font-semibold">{t("reviews.why")}</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {r.triggers.map((x) => (
                <li key={x.kind}>{text(x)}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {r.waiting ? (
          <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">
            {t("reviews.waiting", { ref: r.waiting.ref })}{" "}
            <Link to="/decisions" search={{ id: r.waiting.id, tab: "all" }} className="font-medium underline underline-offset-4">
              {t("common.open")}
            </Link>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="tap">
            <Link to="/merchants/$merchantId" params={{ merchantId: v.m.id }}>
              {t("exposure.action.openMerchant")}
            </Link>
          </Button>
          <Button asChild variant="outline" className="tap">
            <Link to="/drill" search={{ merchant: v.m.id }}>
              {t("merchant.runDrill")}
            </Link>
          </Button>
          {can.propose ? (
            <Button asChild variant="outline" className="tap">
              <Link to="/propose" search={{ merchant: v.m.id }}>
                {t("merchant.proposeReserve")}
              </Link>
            </Button>
          ) : null}
        </div>
        {can.propose ? (
          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-semibold">{t("reviews.formTitle")}</h3>
            <div className="space-y-1.5">
              <Label htmlFor="review-note">{t("reviews.note")}</Label>
              <Textarea id="review-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} />
              <p className="text-xs text-muted-foreground">{t("reviews.noteHint")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="review-next">{t("reviews.next")}</Label>
              <Input id="review-next" type="date" className="tap w-48" min={addDays(today, 1)} max={latest} value={next} onChange={(e) => setNext(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("reviews.nextHint", { band: v.band, date: f.date(latest) })}</p>
            </div>
            <Button type="button" className="tap" disabled={busy || note.trim().length < 10 || !next || next <= today || next > latest} onClick={save}>
              {t("reviews.save")}
            </Button>
          </section>
        ) : (
          <p className="border-t pt-4 text-sm text-muted-foreground">{t("reviews.cannot")}</p>
        )}
      </div>
    </Panel>
  );
}
