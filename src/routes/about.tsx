import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PublicShell } from "@/components/desk/PublicShell";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { LINKS } from "@/lib/links";
import { SISTER_APPS } from "@/lib/sister-apps";
import { cn } from "@/lib/utils";
import disputesImage from "@/assets/about-disputes.webp";
import drillImage from "@/assets/about-drill.webp";
import exposureImage from "@/assets/about-exposure.webp";
import memoImage from "@/assets/about-memo.webp";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: `${en.about.title} · ${en.app.tagline}` },
      { name: "description", content: en.about.intro },
      { property: "og:title", content: en.about.title },
      { property: "og:description", content: en.about.intro },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AboutPage,
});

const ROLES = ["owner", "risk_analyst", "risk_lead", "disputes_specialist", "viewer"] as const;
const TOURS = ["risk_analyst", "risk_lead", "disputes_specialist", "auditor"] as const;
const SCREENS = [
  ["exposure", exposureImage],
  ["drill", drillImage],
  ["disputes", disputesImage],
  ["memo", memoImage],
] as const;

/** On a desktop the heading stands to the left of its text, so the page can be scanned by its headings. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t py-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function AboutPage() {
  const { t, td } = useI18n();
  const f = useFmt();
  const list = (s: string, ordered = false) => {
    const items = s.split("|").map((x) => <li key={x}>{x}</li>);
    return ordered ? <ol className="list-decimal space-y-1.5 pl-5 text-sm">{items}</ol> : <ul className="list-disc space-y-1.5 pl-5 text-sm">{items}</ul>;
  };
  const text = "max-w-3xl text-base leading-relaxed";
  // The case the whole app is built around: 4,000 a day, 60% delivered later, 45 days ahead.
  const figures = [
    ["about.case.exposure", 108000, "about.case.exposureHow"],
    ["about.case.reserve", 12000, "about.case.reserveHow"],
    ["about.case.uncovered", 96000, "about.case.uncoveredHow"],
  ] as const;
  return (
    <PublicShell className="max-w-6xl">
      <main className="mx-auto w-full max-w-6xl px-4 pb-16">
        <header className="grid items-end gap-x-10 gap-y-8 py-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{t("about.portfolio")}</p>
            <h1 className="mt-3 max-w-4xl text-balance text-4xl font-semibold leading-[1.1] tracking-tight lg:text-5xl">{t("about.headline")}</h1>
            <p className="mt-5 max-w-2xl text-lg text-muted-foreground">{t("about.intro")}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild className="h-12">
                <Link to="/demo">{t("about.openDemo")}</Link>
              </Button>
              {LINKS.code ? (
                <Button asChild variant="outline" className="h-12">
                  <a href={LINKS.code} target="_blank" rel="noreferrer">
                    {t("about.code")}
                  </a>
                </Button>
              ) : null}
              {LINKS.linkedin ? (
                <Button asChild variant="outline" className="h-12">
                  <a href={LINKS.linkedin} target="_blank" rel="noreferrer">
                    {t("about.linkedin")}
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
          <p className="border-l-2 border-watch bg-card px-4 py-3 text-sm">{t("app.simulator")}</p>
        </header>

        {LINKS.video ? (
          <video src={LINKS.video} poster="/floodmark-demo.jpg" aria-label={t("about.video")} controls playsInline preload="none"
            className="aspect-video w-full border bg-card" />
        ) : (
          <img src={exposureImage} alt={t("about.screens.exposure")} width={1440} height={900} className="h-auto w-full border" />
        )}

        <div className="mt-12">
          <Section title={t("about.problemTitle")}>
            <p className={text}>{t("about.problem")}</p>
            <dl className="mt-6 grid border bg-card sm:grid-cols-3 sm:divide-x">
              {figures.map(([label, value, how]) => (
                <div key={label} className="px-5 py-5">
                  <dt className="text-sm text-muted-foreground">{t(label)}</dt>
                  <dd className={cn("num mt-1 text-3xl font-medium", label === "about.case.uncovered" && "text-act")}>{f.eur(value)}</dd>
                  <dd className="mt-2 text-sm text-muted-foreground">{t(how)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">{t("about.case.note")}</p>
          </Section>

          <Section title={t("about.roleTitle")}>
            <p className={text}>{t("about.role")}</p>
            <div className="mt-4 max-w-3xl">{list(t("about.roleList"))}</div>
          </Section>

          <Section title={t("about.decisionTitle")}>
            <p className="max-w-3xl text-2xl font-semibold leading-snug tracking-tight">{t("about.decisionClaim")}</p>
            <p className={cn(text, "mt-3")}>{t("about.decision")}</p>
            <div className="mt-6 grid max-w-3xl border bg-card sm:grid-cols-2 sm:divide-x">
              <div className="px-5 py-4">
                <p className="text-sm text-muted-foreground">{t("about.decisionOld")}</p>
                <p className="num mt-1 text-2xl font-medium">{f.eur(43200)}</p>
              </div>
              <div className="px-5 py-4">
                <p className="text-sm text-muted-foreground">{t("about.decisionNew")}</p>
                <p className="num mt-1 text-2xl font-medium">{f.eur(54000)}</p>
              </div>
            </div>
            <p className={cn(text, "mt-4")}>{t("about.decisionCost")}</p>
          </Section>

          <Section title={t("about.whatTitle")}>
            <p className={text}>{t("about.what")}</p>
            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              {SCREENS.filter(([k]) => k !== "exposure" || LINKS.video).map(([k, src]) => (
                <figure key={k} className={cn("border bg-card", k === "drill" && "xl:col-span-2")}>
                  <img src={src} alt={t(`about.screens.${k}`)} loading="lazy" width={1440} height={900} className="h-auto w-full" />
                  <figcaption className="border-t px-4 py-2 text-sm">{t(`about.screens.${k}`)}</figcaption>
                </figure>
              ))}
            </div>
          </Section>

          <Section title={t("about.tourTitle")}>
            <div className="grid gap-6 sm:grid-cols-2">
              {TOURS.map((r) => (
                <div key={r} className="border bg-card px-4 py-4">
                  <h3 className="mb-2 text-sm font-semibold">{t(`roles.${r}`)}</h3>
                  {list([1, 2, 3].map((n) => td(`tour.${r}.${n}.title`)).join("|"), true)}
                </div>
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
            <p className="mt-4 text-sm">
              {t("ai.humanDecides")} {t("about.aiFallback")}
            </p>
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

          <Section title={t("about.builtTitle")}>{list(t("about.built"))}</Section>

          <Section title={t("sister.aboutTitle")}>
            <p className={text}>{t("sister.about")}</p>
            <dl className="mt-4 divide-y border bg-card">
              {SISTER_APPS.map((x) => (
                <div key={x.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
                  <dt className="text-sm font-semibold">
                    <a href={x.url} target="_blank" rel="noopener" className="underline underline-offset-4">
                      {x.name}
                    </a>
                  </dt>
                  <dd className="text-sm">{t(`sister.what.${x.key}`)}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title={t("about.limitsTitle")}>{list(t("about.limits"))}</Section>

          <Section title={t("about.rightsTitle")}>{list(t("about.rights"))}</Section>
        </div>
      </main>
    </PublicShell>
  );
}
