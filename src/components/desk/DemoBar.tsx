import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import { resetSandbox } from "@/lib/desk/sandbox-actions";
import { useSandboxLog } from "@/lib/desk/sandbox";
import { DEMO_NAMES, DEMO_ROLES, useDesk, writeDemoRole } from "@/lib/desk/session";
import type { DemoRole } from "@/lib/desk/types";
import { setTourStep, startTour } from "./tour-state";

/** The line above the demo: what it is, who the visitor is playing, and how to undo what they did. */
export function DemoBar() {
  const { t } = useI18n();
  const desk = useDesk();
  const qc = useQueryClient();
  const router = useRouter();
  const done = useSandboxLog().length;
  const button = "font-semibold underline underline-offset-2 hover:no-underline";
  const play = async (role: DemoRole) => {
    // The tour belongs to the role that started it.
    setTourStep(null);
    writeDemoRole(role);
    await router.invalidate();
    toast.info(t("demo.nowPlaying", { name: DEMO_NAMES[role], role: t(`roles.${role}`) }));
  };
  return (
    <div className="sticky top-0 z-40 flex min-h-7 flex-wrap items-center justify-center gap-x-5 border-b border-watch bg-watch-soft px-4 py-0.5 text-xs text-foreground md:h-7 md:flex-nowrap md:py-0 print:hidden">
      <span role="status" className="truncate font-medium">
        {t("app.demoBanner")}
      </span>
      <label className="flex shrink-0 items-center gap-1.5">
        <span className="hidden lg:inline">{t("demo.playing")}</span>
        <select aria-label={t("demo.switchRole")} value={desk.roleLabel} onChange={(e) => void play(e.target.value as DemoRole)} className="h-5 border border-watch bg-card px-1 text-xs font-medium">
          {DEMO_ROLES.map((r) => (
            <option key={r} value={r}>
              {r === "auditor" ? t("roles.auditor") : `${DEMO_NAMES[r]}, ${t(`roles.${r}`)}`}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className={button} onClick={startTour}>
        {t("tour.open")}
      </button>
      {done > 0 ? (
        <button
          type="button"
          className={button}
          onClick={async () => {
            await resetSandbox(qc);
            toast.success(t("demo.resetDone"));
          }}
        >
          {t("demo.reset", { n: done })}
        </button>
      ) : null}
    </div>
  );
}
