import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Logo } from "@/components/desk/bits";
import { LanguageSwitch } from "@/components/desk/Prefs";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { writeDemoRole } from "@/lib/desk/session";
import type { DemoRole } from "@/lib/desk/types";

export const Route = createFileRoute("/demo")({
  head: () => ({
    meta: [
      { title: `${en.demo.title} · ${en.app.name}` },
      { name: "description", content: en.app.demoBanner },
      { property: "og:title", content: `${en.demo.title} · ${en.app.name}` },
      { property: "og:description", content: en.app.demoBanner },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DemoPage,
});

const ROLES: Array<{ role: DemoRole; to: "/exposure" | "/decisions" | "/disputes" | "/audit"; page: "nav.exposure" | "nav.decisions" | "nav.disputes" | "nav.audit" }> = [
  { role: "risk_analyst", to: "/exposure", page: "nav.exposure" },
  { role: "risk_lead", to: "/decisions", page: "nav.decisions" },
  { role: "disputes_specialist", to: "/disputes", page: "nav.disputes" },
  { role: "auditor", to: "/audit", page: "nav.audit" },
];

function DemoPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh bg-background">
      <div role="status" className="border-b border-watch bg-watch-soft px-4 py-1.5 text-center text-xs font-medium">
        {t("app.demoBanner")}
      </div>
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-4">
        <Link to="/auth" className="flex items-center gap-2">
          <Logo />
          <span className="text-sm font-semibold">{t("app.name")}</span>
        </Link>
        <LanguageSwitch />
      </div>
      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("demo.title")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("demo.intro")}</p>
        <ul className="mt-6 divide-y border bg-card">
          {ROLES.map((r) => (
            <li key={r.role}>
              <button
                type="button"
                onClick={() => {
                  writeDemoRole(r.role);
                  navigate({ to: r.to });
                }}
                className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3 text-left hover:bg-accent"
              >
                <span className="min-w-0">
                  <span className="block text-base font-semibold">{t(`roles.${r.role}`)}</span>
                  <span className="block text-sm text-muted-foreground">{t(`roles.${r.role}Desc`)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{t("demo.opensOn", { page: t(r.page) })}</span>
                </span>
                <span className="shrink-0 text-sm font-medium text-primary underline underline-offset-4">{t("common.open")}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">{t("demo.drillNote")}</p>
        <p className="mt-6 border-l-2 border-watch bg-card px-4 py-3 text-sm">{t("app.simulator")}</p>
      </main>
    </div>
  );
}
