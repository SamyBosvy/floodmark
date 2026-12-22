import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/desk/bits";
import { LanguageSwitch } from "@/components/desk/Prefs";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: `${en.auth.resetTitle} · ${en.app.name}` },
      { name: "description", content: en.auth.resetBody },
      { property: "og:title", content: en.auth.resetTitle },
      { property: "og:description", content: en.auth.resetBody },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPage,
});

function ResetPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The emailed link carries type=recovery; the auth client turns it into a recovery session.
    const recovery = window.location.hash.includes("type=recovery") || new URLSearchParams(window.location.search).has("code");
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (session && recovery)) setState("ready");
    });
    const timer = window.setTimeout(() => {
      void supabase.auth.getSession().then(({ data: s }) => setState((cur) => (cur === "ready" ? cur : s.session && recovery ? "ready" : "invalid")));
    }, 1500);
    return () => {
      data.subscription.unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError(t("auth.errors.weak"));
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(t(err.message.toLowerCase().includes("password") ? "auth.errors.weak" : "auth.errors.generic"));
    navigate({ to: "/exposure", replace: true });
  };

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex w-full max-w-md items-center justify-between px-4 py-4">
        <Link to="/auth" className="flex items-center gap-2">
          <Logo />
          <span className="text-sm font-semibold">{t("app.name")}</span>
        </Link>
        <LanguageSwitch />
      </div>
      <main className="mx-auto w-full max-w-md px-4 pt-8">
        <section className="border bg-card px-5 py-5">
          <h1 className="text-lg font-semibold">{t("auth.resetTitle")}</h1>
          {state === "checking" ? <p className="mt-3 text-sm text-muted-foreground">{t("common.loading")}</p> : null}
          {state === "invalid" ? (
            <>
              <p role="alert" className="mt-3 border border-act bg-act-soft px-3 py-2 text-sm">
                {t("auth.resetInvalid")}
              </p>
              <Button asChild className="mt-4 h-12 w-full">
                <Link to="/auth">{t("auth.backToSignIn")}</Link>
              </Button>
            </>
          ) : null}
          {state === "ready" ? (
            <form onSubmit={submit} className="mt-3 space-y-4" noValidate>
              <p className="text-sm text-muted-foreground">{t("auth.resetBody")}</p>
              {error ? (
                <p role="alert" className="border border-act bg-act-soft px-3 py-2 text-sm">
                  {error}
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="new-password">{t("auth.newPassword")}</Label>
                <div className="relative">
                  <Input id="new-password" type={show ? "text" : "password"} autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 pr-12" />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-label={t(show ? "auth.hidePassword" : "auth.showPassword")} aria-pressed={show} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted-foreground hover:text-foreground">
                    {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">{t("auth.minLength")}</p>
              </div>
              <Button type="submit" disabled={busy} className="h-12 w-full">
                {busy ? t("common.loading") : t("auth.resetSave")}
              </Button>
            </form>
          ) : null}
        </section>
      </main>
    </div>
  );
}
