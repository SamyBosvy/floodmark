import { useEffect } from "react";
import { useNavigate, type NavigateOptions } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { decisionsQuery, disputesQuery } from "@/lib/desk/queries";
import { useSandboxLog } from "@/lib/desk/sandbox";
import { useDesk } from "@/lib/desk/session";
import type { DemoRole } from "@/lib/desk/types";
import { cn } from "@/lib/utils";
import { setTourStep, useTourStep } from "./tour-state";

export const TOUR_STEPS = 3;
interface Step {
  to: NavigateOptions["to"];
  /** Opens this decision. */
  decision?: string;
  search?: Record<string, string>;
  /** The part of the screen it is about: the element with this data-tour name. */
  target: string;
  /** The step is done once the visitor's own log holds one of these actions. */
  done?: string[];
}
/** Every tour ends on something the desk refuses, because that is what it is for. */
const STEPS: Record<DemoRole, [Step, Step, Step]> = {
  risk_analyst: [
    { to: "/exposure", target: "totals" },
    { to: "/drill", target: "run-drill" },
    { to: "/decisions", decision: "DEC-0016", search: { tab: "mine" }, target: "submit", done: ["decision.blocked"] },
  ],
  risk_lead: [
    { to: "/decisions", decision: "DEC-0017", search: { tab: "review" }, target: "effect" },
    { to: "/decisions", decision: "DEC-0017", search: { tab: "review" }, target: "review", done: ["decision.approved", "decision.returned", "decision.rejected"] },
    { to: "/decisions", decision: "DEC-0016", search: { tab: "mine" }, target: "submit", done: ["decision.blocked"] },
  ],
  disputes_specialist: [
    { to: "/disputes", target: "queue" },
    { to: "/disputes", target: "advice" },
    { to: "/disputes", search: { misdated: "1" }, target: "checklist" },
  ],
  auditor: [
    { to: "/audit", search: { group: "block" }, target: "log" },
    { to: "/sql", search: { q: "maker_equals_checker" }, target: "sql-result" },
    { to: "/decisions", decision: "DEC-0016", search: { tab: "all" }, target: "refusal" },
  ],
};

export function Tour() {
  const step = useTourStep();
  return step === null ? null : <TourCard step={Math.min(step, TOUR_STEPS - 1)} />;
}

function TourCard({ step }: { step: number }) {
  const { t, td } = useI18n();
  const desk = useDesk();
  const navigate = useNavigate();
  const log = useSandboxLog();
  const role = desk.roleLabel as DemoRole;
  const s = STEPS[role][step]!;
  const { data: decisions } = useQuery(decisionsQuery(desk.workspaceId));
  const { data: disputes } = useQuery(disputesQuery(desk.workspaceId));
  const { misdated, ...search } = s.search ?? {};
  // The delivery record of this dispute is older than its payment, so it proves nothing.
  const wanted = s.decision ? decisions?.find((d) => d.ref === s.decision)?.id : undefined;
  const ready = s.decision ? wanted !== undefined : misdated ? disputes !== undefined : true;


  // Opening a step goes to its screen, once. Afterwards the visitor is free to look around.
  useEffect(() => {
    if (!ready) return;

    void navigate({ to: s.to, search: { ...search, ...(wanted ? { id: wanted } : {}), ...(misdated ? { evidence: "misdated" } : {}) } } as NavigateOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, step, ready]);

  // Outlines the part the step is about, as soon as the screen has drawn it.
  useEffect(() => {
    if (!ready) return;
    let seen: Element | null = null;
    const look = () => {
      const el = document.querySelector(`[data-tour="${s.target}"]`);
      if (el === seen) return;
      seen?.removeAttribute("data-tour-on");
      if (el && !seen) el.scrollIntoView({ block: el.clientHeight > window.innerHeight * 0.6 ? "start" : "center" });
      el?.setAttribute("data-tour-on", "");
      seen = el;
    };
    const timer = window.setInterval(look, 300);
    return () => {
      window.clearInterval(timer);
      seen?.removeAttribute("data-tour-on");
    };
  }, [role, step, ready, s.target]);

  const done = Boolean(s.done && log.some((a) => s.done?.includes(a.action)));
  const last = step === TOUR_STEPS - 1;
  const text = `tour.${role}.${step + 1}`;
  return (
    <aside aria-label={t("tour.title")} className="fixed inset-x-3 bottom-20 z-40 border-2 border-primary bg-card shadow-lg md:inset-x-auto md:bottom-5 md:right-5 md:w-96 print:hidden">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-2 text-xs text-muted-foreground">
        <span>{t("tour.step", { n: step + 1, total: TOUR_STEPS })}</span>
        <span className="flex flex-1 gap-1" aria-hidden="true">
          {Array.from({ length: TOUR_STEPS }, (_, i) => (
            <span key={i} className={cn("h-1 flex-1", i <= step ? "bg-primary" : "bg-muted")} />
          ))}
        </span>
        <button type="button" onClick={() => setTourStep(null)} aria-label={t("tour.close")} className="p-1 hover:bg-accent">
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>
      <div aria-live="polite" className="px-4 py-3">
        <h2 className="text-base font-semibold">{td(`${text}.title`)}</h2>
        <p className="mt-1 text-sm">{td(`${text}.body`)}</p>
        {done ? (
          <p className="mt-2 flex gap-2 border-l-2 border-safe bg-safe-soft px-3 py-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-safe" aria-hidden="true" />
            <span>{td(`${text}.done`)}</span>
          </p>
        ) : null}
      </div>
      <footer className="flex justify-between gap-2 border-t px-4 py-2">
        <Button type="button" variant="outline" size="sm" className="tap" disabled={step === 0} onClick={() => setTourStep(step - 1)}>
          {t("tour.back")}
        </Button>
        <Button type="button" size="sm" className="tap" onClick={() => setTourStep(last ? null : step + 1)}>
          {t(last ? "tour.finish" : "tour.next")}
        </Button>
      </footer>
    </aside>
  );
}
