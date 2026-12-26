import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { Logo } from "./bits";
import { LanguageSwitch } from "./Prefs";

/** The frame of every page outside the desk: the name on the left, the language on the right. */
export function PublicShell({ children, className, banner }: { children: ReactNode; className?: string; banner?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {banner}
      <div className={cn("mx-auto flex w-full items-center justify-between px-4 py-4", className)}>
        <Link to="/auth" className="flex items-center gap-2">
          <Logo />
          <span>
            <span className="block text-sm font-semibold leading-tight">{t("app.name")}</span>
            <span className="block text-xs text-muted-foreground">{t("app.company")}</span>
          </span>
        </Link>
        <LanguageSwitch />
      </div>
      {children}
      <footer className="mt-auto border-t px-4 py-4 text-center text-[11px] text-muted-foreground">{t("app.copyright")}</footer>
    </div>
  );
}

/** A page with one message, such as "not found". The water stands at the foot of it, held by its wall. */
export function MessagePage({ code, title, body, children }: { code?: string; title: string; body: string; children: ReactNode }) {
  return (
    <PublicShell className="max-w-5xl">
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-12">
        {code ? <p className="num text-7xl font-medium text-primary">{code}</p> : null}
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 max-w-xl text-muted-foreground">{body}</p>
        <div className="mt-8 flex flex-wrap gap-3">{children}</div>
      </main>
      <svg viewBox="0 0 1200 120" preserveAspectRatio="none" className="h-24 w-full sm:h-32" aria-hidden="true">
        <rect y="50" width="744" height="70" className="fill-water" />
        <line x1="0" x2="744" y1="50" y2="50" className="stroke-foreground" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <rect x="744" y="20" width="16" height="100" className="fill-foreground" />
        <line x1="744" x2="1200" y1="119" y2="119" className="stroke-foreground" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </PublicShell>
  );
}
