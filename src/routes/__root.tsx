import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Outlet, Link, createRootRouteWithContext, useRouter, HeadContent, Scripts, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { MessagePage } from "@/components/desk/PublicShell";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { setupServiceWorker } from "@/lib/pwa";

function NotFoundComponent() {
  const { t } = useI18n();
  return (
    <MessagePage code="404" title={t("common.notFound")} body={t("common.notFoundBody")}>
      <Button asChild className="h-12">
        <Link to="/exposure">{t("common.goHome")}</Link>
      </Button>
      <Button asChild variant="outline" className="h-12">
        <Link to="/demo">{t("auth.openDemo")}</Link>
      </Button>
    </MessagePage>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const { t } = useI18n();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <MessagePage title={t("common.errorTitle")} body={t("common.errorBody")}>
      <Button
        type="button"
        className="h-12"
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        {t("common.retry")}
      </Button>
      <Button asChild variant="outline" className="h-12">
        <a href="/">{t("common.goHome")}</a>
      </Button>
    </MessagePage>
  );
}

/** Where the app is published. Link previews need full addresses, and the servers that draw them do not run the app. */
const SITE = "https://floodmark.samybosvy.com";

/** Runs before anything is drawn, so a reader who chose dark never sees the light page first. */
const THEME_FIRST = `try{if(localStorage.getItem("fm.theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      // A training simulator with synthetic data: keep every page out of search engines.
      { name: "robots", content: "noindex, nofollow" },
      { name: "theme-color", content: "#0F5C56" },
      { title: `${en.app.name} · ${en.app.tagline}` },
      { name: "description", content: en.app.description },
      { name: "author", content: "Samy Bosvy" },
      { name: "copyright", content: en.app.copyright },
      { property: "og:title", content: `${en.app.name} · ${en.app.tagline}` },
      { property: "og:description", content: en.app.description },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: en.app.name },
      { property: "og:image", content: `${SITE}/og.png` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: en.app.previewAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: `${SITE}/og.png` },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    // The theme script below may add a class before React starts.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_FIRST }} />
        <HeadContent />
      </head>
      <body>
        <I18nProvider>{children}</I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    void setupServiceWorker().catch(() => undefined);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" />
    </QueryClientProvider>
  );
}
