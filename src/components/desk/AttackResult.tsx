import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { ATTACKS, CARD_TESTING, CARD_TESTING_SOURCES, DEFAULT_FEES, LIMITS, cardTestingAlert, limitTable, stoppedShare, verdictOf, type AttackPlan, type AttackResult as Result, type Limits, type Run, type Shop, type Thresholds } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "./bits";

const VERDICT_LEVEL = { stopped: "safe", slowed: "watch", through: "act" } as const;
const clock = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.round(minute % 60)).padStart(2, "0")}`;

/** The attack in twelve equal steps: what the limits stopped, and what still reached the banks. */
export function AttackChart({ run, hours }: { run: Run; hours: number }) {
  const { t } = useI18n();
  const f = useFmt();
  const top = Math.max(...run.steps.map((s) => s.tried), 1);
  const from = (i: number) => clock(CARD_TESTING.startMinute + i * hours * 5);
  return (
    <figure className="px-4 pb-3 pt-4">
      <div className="flex h-40 items-end gap-1.5 border-b border-foreground" aria-hidden="true">
        {run.steps.map((s, i) => (
          <div key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-0.5" title={t("attack.step", { from: from(i), to: from(i + 1), tried: f.num(s.tried), through: f.num(s.through) })}>
            <div className="bg-water" style={{ height: `${((s.tried - s.through) / top) * 96}%` }} />
            <div className="bg-act" style={{ height: `${(s.through / top) * 96}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span className="num">{from(0)}</span>
        <span className="num">{from(6)}</span>
        <span className="num">{from(12)}</span>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-2">
          <span className="size-3 bg-act" aria-hidden="true" />
          {t("attack.legendThrough", { n: f.num(run.through) })}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 bg-water" aria-hidden="true" />
          {t("attack.legendStopped", { n: f.num(run.tried - run.through) })}
        </span>
      </figcaption>
      <div className="sr-only">
        <table>
          <tbody>
            {run.steps.map((s, i) => (
              <tr key={i}>
                <td>{t("attack.step", { from: from(i), to: from(i + 1), tried: f.num(s.tried), through: f.num(s.through) })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function AttackOutcome({ r, plan, limits, shop, th, failedAvg }: { r: Result; plan: AttackPlan; limits: Limits; shop: Shop; th: Thresholds; failedAvg: number }) {
  const { t } = useI18n();
  const f = useFmt();
  const share = stoppedShare(r.after);
  const verdict = verdictOf(share);
  const cost = (x: Run) => x.found * (CARD_TESTING.amount + DEFAULT_FEES.dispute) + x.retryFees;
  const alert = (x: Run) => t(cardTestingAlert(x.declines, failedAvg, th) ? "attack.alertYes" : "attack.alertNo");
  const helpers = LIMITS.filter((l) => r.after.stoppedBy[l] > 0).sort((a, b) => r.after.stoppedBy[b] - r.after.stoppedBy[a]);
  const rows: Array<[key: "through" | "found" | "cost" | "visa" | "alert" | "dayCustomers", before: string, after: string]> = [
    ["through", f.num(r.before.through), f.num(r.after.through)],
    ["found", f.num(r.before.found), f.num(r.after.found)],
    ["cost", f.eur(cost(r.before)), f.eur(cost(r.after))],
    ["visa", f.pct(r.visaShare.before), f.pct(r.visaShare.after)],
    ["alert", alert(r.before), alert(r.after)],
    ["dayCustomers", "0", f.num(r.after.customersStopped)],
  ];
  const cell = "px-4 py-2.5";
  return (
    <>
      <Panel title={t(`attack.verdict.${verdict}`)} hint={t(`attack.about.${plan.attack}`)} actions={<Tag level={VERDICT_LEVEL[verdict]}>{t("attack.stoppedShare", { x: f.pct(share) })}</Tag>}>
        <div aria-live="polite">
          <AttackChart run={r.after} hours={plan.hours} />
          <p className="border-t px-4 py-3 text-sm">
            {helpers.length ? t("attack.by", { list: helpers.map((l) => `${t(`attack.limit.${l}`).toLowerCase()} (${f.num(r.after.stoppedBy[l])})`).join(", ") }) : t(LIMITS.some((l) => limits[l] > 0) ? `attack.miss.${plan.attack}` : "attack.noLimits")}
          </p>
        </div>
      </Panel>
      <Panel title={t("attack.beforeAfter")} hint={t("attack.beforeAfterHint")}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted text-xs text-muted-foreground">
              <tr>
                <th className={cn(cell, "font-medium")}>{t("attack.col.what")}</th>
                <th className={cn(cell, "text-right font-medium")}>{t("attack.col.before")}</th>
                <th className={cn(cell, "text-right font-medium")}>{t("attack.col.after")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(([k, a, b]) => (
                <tr key={k} className="align-top">
                  <td className={cell}>
                    {t(`attack.row.${k}`)}
                    <span className="block text-xs text-muted-foreground">
                      {t(`attack.rowNote.${k}`, { fee: f.eur(DEFAULT_FEES.dispute), retry: f.eur(CARD_TESTING.mcRetryFee, 2), share: f.pct(CARD_TESTING.visaShare), count: f.num(CARD_TESTING.visaCount), tries: f.num(r.before.visaTries), multiple: th.cardTestingMultiple })}
                    </span>
                  </td>
                  <td className={cn(cell, "num text-right")}>{a}</td>
                  <td className={cn(cell, "num text-right font-semibold")}>{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-4 py-3 text-sm">{r.month.customersStopped ? t("attack.monthSome", { n: r.month.customersStopped, all: f.num(r.month.customers) }) : t("attack.monthNone", { all: f.num(r.month.customers) })}</p>
      </Panel>
      <EachLimit shop={shop} plan={plan} limits={limits} />
    </>
  );
}

function EachLimit({ shop, plan, limits }: { shop: Shop; plan: AttackPlan; limits: Limits }) {
  const { t } = useI18n();
  const f = useFmt();
  const cell = "px-4 py-2.5";
  return (
    <Panel title={t("attack.eachTitle")} hint={t("attack.eachHint")}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted text-xs text-muted-foreground">
            <tr>
              <th className={cn(cell, "font-medium")}>{t("attack.limitsTitle")}</th>
              {ATTACKS.map((a) => (
                <th key={a} className={cn(cell, "text-right font-medium", a === plan.attack && "text-foreground")}>
                  {t(`attack.kind.${a}`)}
                </th>
              ))}
              <th className={cn(cell, "text-right font-medium")}>{t("attack.col.customers")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {limitTable(shop, plan.size, plan.hours, limits).map((row) => (
              <tr key={row.limit}>
                <td className={cell}>
                  {t(`attack.limit.${row.limit}`)} <span className="num text-muted-foreground">({row.at})</span>
                </td>
                {ATTACKS.map((a) => {
                  const x = row.stopped[a];
                  return (
                    <td key={a} className={cn(cell, "text-right", a === plan.attack && "bg-accent")}>
                      <Tag level={VERDICT_LEVEL[verdictOf(x)]}>{f.pct(x)}</Tag>
                    </td>
                  );
                })}
                <td className={cn(cell, "num text-right")}>{row.customers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function AttackRules() {
  const { t } = useI18n();
  const f = useFmt();
  const c = CARD_TESTING;
  return (
    <Panel className="mt-6" title={t("attack.rulesTitle")}>
      <ul className="list-disc space-y-1.5 py-4 pl-9 pr-4 text-sm leading-relaxed">
        <li>{t("attack.rule.made", { list: f.pct(c.worksList), guess: f.pct(c.worksGuess), robots: f.pct(1 - c.robotsPass), giveUp: f.pct(c.customersGiveUp), once: f.pct(c.mistypeOnce), often: f.pct(c.mistypeOften), shared: f.pct(c.sharedAddress) })}</li>
        <li>{t("attack.rule.adapt")}</li>
        <li>{t("attack.rule.refund")}</li>
        <li>{t("attack.rule.visa", { share: f.pct(c.visaShare), count: f.num(c.visaCount) })}</li>
        <li>{t("attack.rule.mastercard", { fee: f.eur(c.mcRetryFee, 2), n: c.mcFreeDeclines })}</li>
        <li>
          {t("desk.rules.checked", { date: f.date(CARD_TESTING_SOURCES.checkedOn) })}{" "}
          {(["stripe", "visa", "mastercard"] as const).map((k, i) => (
            <span key={k}>
              {i ? ", " : ""}
              <a href={CARD_TESTING_SOURCES[k]} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {t(`attack.source.${k}`)}
              </a>
            </span>
          ))}
          .
        </li>
      </ul>
    </Panel>
  );
}
