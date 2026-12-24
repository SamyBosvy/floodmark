import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { useDeskFn } from "@/lib/desk/actions";
import { useDesk, useDeskAction } from "@/lib/desk/session";
import type { DisputeRow } from "@/lib/desk/types";
import { addDays } from "@/lib/format";
import { CE3_DESCRIPTION_MAX, CE3_MATCHES, CE3_SOURCES, ce3Window, checkCe3, type Ce3Input, type Ce3Problem, type EarlierPayment } from "@/lib/risk";
import { cn } from "@/lib/utils";

const empty = (): EarlierPayment => ({ paidOn: "", bought: "", reportedAsFraud: false });
/** Which problems belong to which line of the list. */
const LINES: Array<{ key: "age" | "clean" | "match" | "words"; problems: Ce3Problem[] }> = [
  { key: "age", problems: ["too_recent", "too_old", "same_payment"] },
  { key: "clean", problems: ["reported"] },
  { key: "match", problems: ["no_device_or_ip", "one_match"] },
  { key: "words", problems: ["description"] },
];

/** Two earlier payments against Visa's rule, line by line. Only a history that meets it can be filed. */
export function Ce3Check({ d }: { d: DisputeRow }) {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const file = useDeskFn("addPurchaseHistory");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [i, setI] = useState<Ce3Input>({ payments: [empty(), empty()], matches: [], bought: "" });
  const span = ce3Window(d.opened_on);
  const problems = checkCe3(d, i);
  const blank = !i.payments[0].paidOn && !i.payments[1].paidOn && i.matches.length === 0;
  const pay = (n: 0 | 1, patch: Partial<EarlierPayment>) => setI((x) => ({ ...x, payments: (n === 0 ? [{ ...x.payments[0], ...patch }, x.payments[1]] : [x.payments[0], { ...x.payments[1], ...patch }]) as Ce3Input["payments"] }));
  const example = () =>
    setI({
      payments: [
        { paidOn: addDays(d.opened_on, -290), bought: t("ce3.example.first"), reportedAsFraud: false },
        { paidOn: addDays(d.opened_on, -170), bought: t("ce3.example.second"), reportedAsFraud: false },
      ],
      matches: ["device", "account"],
      bought: t("ce3.example.disputed"),
    });
  const save = async () => {
    setBusy(true);
    await act(() => file({ data: { disputeId: d.id, ...i } }), { success: (r) => t("ce3.filed", { ref: r.ref }) });
    setBusy(false);
  };
  return (
    <section className="border">
      <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{t("ce3.title")}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("ce3.lead")}</p>
        </div>
        <Button type="button" variant="outline" className="tap" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          {t(open ? "common.close" : "ce3.open")}
        </Button>
      </div>
      {open ? (
        <div className="space-y-4 border-t px-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p>{t("ce3.window", { from: f.date(span.from), to: f.date(span.to) })}</p>
            {desk.mode === "demo" ? (
              <button type="button" onClick={example} className="tap text-sm font-medium text-primary underline underline-offset-4">
                {t("ce3.fill")}
              </button>
            ) : null}
          </div>
          {([0, 1] as const).map((n) => (
            <fieldset key={n} className="grid gap-3 @md:grid-cols-[11rem_minmax(0,1fr)]">
              <legend className="mb-1.5 text-sm font-medium">{t(n === 0 ? "ce3.first" : "ce3.second")}</legend>
              <div className="space-y-1.5">
                <Label htmlFor={`ce3-date-${n}`}>{t("ce3.paidOn")}</Label>
                <Input id={`ce3-date-${n}`} type="date" className="tap" max={d.opened_on} value={i.payments[n].paidOn} onChange={(e) => pay(n, { paidOn: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`ce3-what-${n}`}>{t("ce3.bought")}</Label>
                <Input id={`ce3-what-${n}`} className="tap" maxLength={CE3_DESCRIPTION_MAX} value={i.payments[n].bought} onChange={(e) => pay(n, { bought: e.target.value })} />
              </div>
              <label className="flex min-h-9 items-center gap-2 text-sm @md:col-span-2">
                <Checkbox checked={i.payments[n].reportedAsFraud} onCheckedChange={(c) => pay(n, { reportedAsFraud: c === true })} />
                {t("ce3.reported")}
              </label>
            </fieldset>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="ce3-what-disputed">{t("ce3.disputedBought")}</Label>
            <Input id="ce3-what-disputed" className="tap" maxLength={CE3_DESCRIPTION_MAX} value={i.bought} onChange={(e) => setI((x) => ({ ...x, bought: e.target.value }))} />
          </div>
          <fieldset>
            <legend className="text-sm font-medium">{t("ce3.matches")}</legend>
            <div className="mt-1 grid gap-x-4 @md:grid-cols-2">
              {CE3_MATCHES.map((m) => (
                <label key={m} className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox checked={i.matches.includes(m)} onCheckedChange={(c) => setI((x) => ({ ...x, matches: c === true ? [...x.matches, m] : x.matches.filter((y) => y !== m) }))} />
                  {t(`ce3.match.${m}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <ul className="divide-y border text-sm" aria-live="polite">
            {LINES.map((l) => {
              const wrong = problems.filter((p) => l.problems.includes(p));
              const fine = wrong.length === 0;
              return (
                <li key={l.key} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2 px-3 py-2">
                  {fine ? <Check className="mt-0.5 size-4 text-safe" aria-hidden="true" /> : <X className={cn("mt-0.5 size-4", blank ? "text-muted-foreground" : "text-act")} aria-hidden="true" />}
                  <span>
                    {t(`ce3.line.${l.key}`)}
                    {!fine && !blank ? <span className="block font-medium">{wrong.map((p) => t(`ce3.problem.${p}`)).join(" ")}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className={cn("text-sm font-medium", problems.length === 0 && "text-safe")}>{t(problems.length === 0 ? "ce3.meets" : "ce3.notYet")}</p>
          <Button type="button" className="tap" disabled={busy || problems.length > 0} onClick={save}>
            {t("ce3.file")}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t("ce3.note")}{" "}
            <a className="underline underline-offset-4" href={CE3_SOURCES.visaGuide} target="_blank" rel="noopener">
              {t("desk.rules.sourceVisa")}
            </a>
            ,{" "}
            <a className="underline underline-offset-4" href={CE3_SOURCES.change} target="_blank" rel="noopener">
              {t("ce3.sourceChange")}
            </a>
            .
          </p>
        </div>
      ) : null}
    </section>
  );
}
