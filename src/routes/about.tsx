import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/desk/bits";
import { InstallButton } from "@/components/desk/InstallButton";
import { LanguageSwitch } from "@/components/desk/Prefs";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import exposureImage from "@/assets/exposure.png.asset.json";
import drillImage from "@/assets/drill.png.asset.json";
import deskImage from "@/assets/desk.png.asset.json";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: `${en.about.title} · ${en.app.tagline}` },
      { name: "description", content: en.about.what.slice(0, 155) },
      { property: "og:title", content: en.about.title },
      { property: "og:description", content: en.about.portfolio },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AboutPage,
});

const ROLES = ["owner", "risk_analyst", "risk_lead", "disputes_specialist", "viewer"] as const;
const TOURS = ["risk_analyst", "risk_lead", "disputes_specialist", "auditor"] as const;
const SCREEN_IMAGES = { exposure: exposureImage.url, drill: drillImage.url, desk: deskImage.url };
const SCREENS = ["exposure", "drill", "desk"] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t py-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function AboutPage() {
  const { t } = useI18n();
  const list = (s: string, ordered = false) => {
    const items = s.split("|").map((x) => <li key={x}>{x}</li>);
    return ordered ? <ol className="list-decimal space-y-1.5 pl-5 text-sm">{items}</ol> : <ul className="list-disc space-y-1.5 pl-5 text-sm">{items}</ul>;
  };
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-4">
        <Link to="/auth" className="flex items-center gap-2">
          <Logo />
          <span className="text-sm font-semibold">{t("app.name")}</span>
        </Link>
        <LanguageSwitch />
      </div>
      <main className="mx-auto w-full max-w-4xl px-4 pb-16">
        <header className="py-8">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("about.portfolio")}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{t("about.title")}</h1>
          <p className="mt-4 border-l-2 border-watch bg-card px-4 py-3 text-sm">{t("app.simulator")}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button asChild className="h-12">
              <Link to="/demo">{t("about.openDemo")}</Link>
            </Button>
            <Button asChild variant="outline" className="h-12">
              <Link to="/exposure">{t("common.goHome")}</Link>
            </Button>
            <InstallButton className="h-12" />
          </div>
        </header>

        <Section title={t("about.whatTitle")}>
          <p className="max-w-3xl text-sm leading-relaxed">{t("about.what")}</p>
        </Section>

        <Section title={t("about.whoTitle")}>
          <dl className="divide-y border bg-card">
            {ROLES.map((r) => (
              <div key={r} className="grid gap-1 px-4 py-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
                <dt className="text-sm font-semibold">{t(`roles.${r}`)}</dt>
                <dd className="text-sm">{t(`roles.${r}Desc`)}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section title={t("about.tourTitle")}>
          <div className="grid gap-6 sm:grid-cols-2">
            {TOURS.map((r) => (
              <div key={r} className="border bg-card px-4 py-4">
                <h3 className="mb-2 text-sm font-semibold">{t(`roles.${r}`)}</h3>
                {list(t(`about.tour.${r}`), true)}
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("about.screensTitle")}>
          <div className="space-y-6">
            {SCREENS.map((s) => (
              <figure key={s} className="border bg-card">
                <img src={SCREEN_IMAGES[s]} alt={t(`about.screens.${s}`)} loading="lazy" width={1280} height={800} className="h-auto w-full" />
                <figcaption className="border-t px-4 py-2 text-sm">{t(`about.screens.${s}`)}</figcaption>
              </figure>
            ))}
          </div>
        </Section>

        <Section title={t("about.rulesTitle")}>{list(t("about.rules"))}</Section>

        <Section title={t("about.aiTitle")}>
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="border border-safe bg-card px-4 py-4">
              <h3 className="mb-2 text-sm font-semibold">{t("about.aiMay")}</h3>
              {list(t("about.aiMayList"))}
            </div>
            <div className="border border-act bg-card px-4 py-4">
              <h3 className="mb-2 text-sm font-semibold">{t("about.aiMayNot")}</h3>
              {list(t("about.aiMayNotList"))}
            </div>
          </div>
          <p className="mt-4 text-sm">{t("ai.humanDecides")} {t("about.aiFallback")}</p>
        </Section>

        <Section title={t("about.limitsTitle")}>{list(t("about.limits"))}</Section>
      </main>
    </div>
  );
}
