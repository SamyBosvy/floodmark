import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { AttackOutcome, AttackRules } from "@/components/desk/AttackResult";
import { MerchantSelect } from "@/components/desk/MerchantSelect";
import { Empty, PageHeader, Panel } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { useDeskFn } from "@/lib/desk/actions";
import { portfolioQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import { ATTACKS, ATTACK_HOURS, ATTACK_SIZES, LIMITS, LIMIT_RANGE, NO_LIMITS, START_LIMITS, simulateAttack, stoppedShare, type Attack, type AttackPlan, type Limits, type Shop } from "@/lib/risk";

/** The limits travel in the address as four numbers, so a result can be shared as a link. */
const readLimits = (x: string | undefined): Limits => {
  // One limit to begin with: the obvious one, and the one this attack walks around.
  if (!x) return { ...NO_LIMITS, address: START_LIMITS.address };
  const n = x.split("-").map(Number);
  return Object.fromEntries(LIMITS.map((l, i) => [l, n[i] ? Math.min(LIMIT_RANGE[l][1], Math.max(LIMIT_RANGE[l][0], Math.round(n[i]))) : 0])) as Limits;
};
const writeLimits = (l: Limits) => LIMITS.map((k) => l[k]).join("-");

export const Route = createFileRoute("/_desk/attack")({
  validateSearch: z.object({
    m: z.string().optional(),
    a: z.enum(ATTACKS).optional().catch(undefined),
    n: z.number().optional().catch(undefined),
    h: z.number().optional().catch(undefined),
    l: z.string().optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: `${en.attack.title} · ${en.app.name}` }, { name: "description", content: en.attack.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery]),
  component: AttackPage,
});

function AttackPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const addNote = useDeskFn("addNote");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const [saving, setSaving] = useState(false);
  const shops = p.active.filter((v) => v.metrics.online_count_30 > 0).sort((a, b) => a.m.name.localeCompare(b.m.name));
  // Starts on a merchant that was really attacked in the figures, if there is one.
  const v = shops.find((x) => x.m.id === search.m) ?? shops.find((x) => x.cardTesting.alert) ?? shops[0];
  const attack: Attack = search.a ?? "spread";
  const size = ATTACK_SIZES.find((x) => x === search.n) ?? 2_000;
  const hours = ATTACK_HOURS.find((x) => x === search.h) ?? 3;
  const code = writeLimits(readLimits(search.l));
  const payments = v?.metrics.online_count_30 ?? 0;
  const visaShare = v && v.metrics.online_count_mtd > 0 ? v.metrics.visa_online_mtd / v.metrics.online_count_mtd : 0.5;
  const { shop, plan, limits, r } = useMemo(() => {
    const s: Shop = { onlinePayments30: payments, visaShare };
    const a: AttackPlan = { attack, size, hours };
    const l = readLimits(code);
    return { shop: s, plan: a, limits: l, r: simulateAttack(s, a, l) };
  }, [payments, visaShare, attack, size, hours, code]);
  if (!v) return <Empty>{t("attack.noShop")}</Empty>;

  const go = (next: Partial<{ m: string; a: Attack; n: number; h: number; l: string }>) => navigate({ to: ".", search: (s) => ({ ...s, ...next }), replace: true, resetScroll: false });
  const set = (next: Partial<Limits>) => go({ l: writeLimits({ ...limits, ...next }) });
  const on = LIMITS.filter((l) => limits[l] > 0);
  const save = async () => {
    setSaving(true);
    const note = t("attack.noteText", {
      attack: t(`attack.kind.${attack}`), n: f.num(size), hours, limits: on.length ? on.map((l) => `${t(`attack.limit.${l}`)} ${limits[l]}`).join(", ") : t("attack.noneOn"),
      share: f.pct(stoppedShare(r.after)), before: f.num(r.before.found), after: f.num(r.after.found), customers: r.month.customersStopped, all: f.num(r.month.customers),
    });
    await act(() => addNote({ data: { merchantId: v.m.id, note } }), { success: t("attack.noteSaved") });
    setSaving(false);
  };
  const choice = <T extends number>(id: string, label: string, value: T, options: readonly T[], show: (x: T) => string, change: (x: T) => void) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={String(value)} onValueChange={(x) => change(Number(x) as T)}>
        <SelectTrigger id={id} className="tap bg-card">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((x) => (
            <SelectItem key={x} value={String(x)}>
              {show(x)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader title={t("attack.title")} lead={t("attack.lead")} />
      <div className="grid items-start gap-6 lg:grid-cols-[24rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel title={t("attack.attackTitle")}>
            <div className="space-y-4 px-4 py-4">
              <MerchantSelect merchants={shops} value={v.m.id} onChange={(m) => go({ m })} />
              <p className="text-xs text-muted-foreground">{t("attack.shop", { n: f.num(payments) })}</p>
              <fieldset>
                <legend className="mb-1 text-sm font-medium">{t("attack.kindLabel")}</legend>
                {ATTACKS.map((a) => (
                  <label key={a} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="attack-kind" className="size-4 accent-primary" checked={a === attack} onChange={() => go({ a })} />
                    {t(`attack.kind.${a}`)}
                  </label>
                ))}
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                {choice("attack-size", t("attack.sizeLabel"), size, ATTACK_SIZES, (x) => f.num(x), (n) => go({ n }))}
                {choice("attack-hours", t("attack.hoursLabel"), hours, ATTACK_HOURS, (x) => t("attack.hours", { n: x }), (h) => go({ h }))}
              </div>
            </div>
          </Panel>
          <Panel title={t("attack.limitsTitle")} hint={t("attack.limitsHint")}>
            <div className="divide-y">
              {LIMITS.map((l) => {
                const off = limits[l] === 0;
                const [min, max] = LIMIT_RANGE[l];
                return (
                  <div key={l} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor={`limit-${l}`} className="leading-snug">
                        {t(`attack.limit.${l}`)}
                      </Label>
                      <Switch id={`limit-${l}`} checked={!off} onCheckedChange={(c) => set({ [l]: c ? START_LIMITS[l] : 0 })} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t(`attack.limitNote.${l}`, { n: limits[l] || START_LIMITS[l] })}</p>
                    {off ? null : <Slider min={min} max={max} step={1} value={[limits[l]]} onValueChange={(x) => set({ [l]: x[0] ?? min })} aria-label={t(`attack.limit.${l}`)} className="py-3" />}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-2 px-4 py-3">
                <Button type="button" variant="outline" size="sm" className="tap" onClick={() => set(START_LIMITS)}>
                  {t("attack.allOn")}
                </Button>
                <Button type="button" variant="outline" size="sm" className="tap" onClick={() => set(NO_LIMITS)}>
                  {t("attack.allOff")}
                </Button>
                {permissions(desk).disputes ? (
                  <Button type="button" variant="outline" size="sm" className="tap" disabled={saving} onClick={save}>
                    {t("attack.saveNote")}
                  </Button>
                ) : null}
              </div>
            </div>
          </Panel>
        </div>
        <div className="min-w-0 space-y-6">
          <AttackOutcome r={r} plan={plan} limits={limits} shop={shop} th={p.thresholds} failedAvg={v.metrics.failed_avg_30} />
        </div>
      </div>
      <AttackRules />
    </>
  );
}
