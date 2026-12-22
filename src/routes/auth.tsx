import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/desk/bits";
import { InstallButton } from "@/components/desk/InstallButton";
import { LanguageSwitch } from "@/components/desk/Prefs";
import { useI18n, type TKey } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { prepareSignupFn } from "@/lib/desk/desk.functions";
import { readDemoRole } from "@/lib/desk/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { mode?: "create"; email?: string; notice?: "norole" } => {
    const out: { mode?: "create"; email?: string; notice?: "norole" } = {};
    if (s["mode"] === "create") out.mode = "create";
    if (typeof s["email"] === "string" && s["email"].length < 255) out.email = s["email"];
    if (s["notice"] === "norole") out.notice = "norole";
    return out;
  },
  head: () => ({
    meta: [
      { title: `${en.auth.title} · ${en.app.tagline}` },
      { name: "description", content: en.app.simulator },
      { property: "og:title", content: en.auth.title },
      { property: "og:description", content: en.app.simulator },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "create" | "forgot";

function authError(message: string): TKey {
  const m = message.toLowerCase();
  if (m.includes("not_invited") || m.includes("database error")) return "auth.errors.notInvited";
  if (m.includes("invalid login")) return "auth.errors.invalid";
  if (m.includes("not confirmed")) return "auth.errors.unconfirmed";
  if (m.includes("already registered") || m.includes("already been registered")) return "auth.errors.exists";
  if (m.includes("password")) return "auth.errors.weak";
  if (m.includes("rate") || m.includes("too many") || m.includes("seconds")) return "auth.errors.rate";
  return "auth.errors.generic";
}

function AuthPage() {
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const prepare = useServerFn(prepareSignupFn);
  const [mode, setMode] = useState<Mode>(search.mode === "create" ? "create" : "signin");
  const [email, setEmail] = useState(search.email ?? "");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TKey | null>(search.notice === "norole" ? "auth.errors.noRole" : null);
  const [notice, setNotice] = useState<TKey | null>(null);

  // Someone already signed in goes straight to the desk (unless they were sent back for lack of a role).
  useEffect(() => {
    if (search.notice === "norole" || readDemoRole()) return;
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) navigate({ to: "/exposure", replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate, search.notice]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const mail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return setError("auth.errors.emailFormat");
    if (mode !== "forgot" && password.length < 8) return setError("auth.errors.weak");
    setBusy(true);
    try {
      if (mode === "signin") {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) return setError(authError(err.message));
        navigate({ to: "/exposure", replace: true });
      } else if (mode === "create") {
        await prepare({ data: { email: mail } });
        const { data, error: err } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth`, data: { display_name: name.trim() } },
        });
        if (err) return setError(authError(err.message));
        if (data.user && data.user.identities?.length === 0) return setError("auth.errors.exists");
        if (data.session) navigate({ to: "/exposure", replace: true });
        else {
          setNotice("auth.checkEmail");
          setMode("signin");
          setPassword("");
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${window.location.origin}/reset-password` });
        if (err) return setError(authError(err.message));
        setNotice("auth.resetSent");
      }
    } catch {
      setError("errors.network");
    } finally {
      setBusy(false);
    }
  };

  const tab = (m: Mode, label: TKey) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => {
        setMode(m);
        setError(null);
        setNotice(null);
      }}
      className={cn("h-12 flex-1 border-b-2 text-sm font-medium", mode === m ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {t(label)}
    </button>
  );

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="text-sm font-semibold">{t("app.name")}</span>
        </div>
        <LanguageSwitch />
      </div>
      <main className="mx-auto grid w-full max-w-5xl gap-8 px-4 pb-16 pt-4 md:grid-cols-[minmax(0,1fr)_24rem] md:pt-12">
        <section className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("app.tagline")}</p>
          <h1 className="mt-2 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">{t("exposure.lead")}</h1>
          <div className="mt-6 max-w-xl border-l-2 border-watch bg-card px-4 py-3 text-sm">{t("app.simulator")}</div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Button asChild size="lg" className="h-12">
              <Link to="/demo">{t("auth.openDemo")}</Link>
            </Button>
            <InstallButton className="h-12" />
            <Link to="/about" className="inline-flex h-12 items-center text-sm font-medium text-primary underline underline-offset-4">
              {t("auth.about")}
            </Link>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{t("auth.demoHint")}</p>
          {/* The high-water line: where a loss would reach, against the reserve. */}
          <div className="mt-10 hidden max-w-xl md:block" aria-hidden="true">
            <div className="relative h-28 border-b border-l border-r border-foreground/60">
              <div className="absolute inset-x-0 bottom-0 h-20 bg-water/25" />
              <div className="absolute inset-x-0 bottom-20 h-px bg-foreground" />
              <div className="absolute bottom-0 left-8 h-9 w-2 bg-foreground" />
            </div>
          </div>
        </section>

        <section className="border bg-card" aria-label={t("auth.title")}>
          {mode === "forgot" ? (
            <div className="border-b px-5 py-4">
              <h2 className="text-base font-semibold">{t("auth.forgotTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("auth.forgotBody")}</p>
            </div>
          ) : (
            <div role="tablist" className="flex border-b">
              {tab("signin", "auth.signIn")}
              {tab("create", "auth.createAccount")}
            </div>
          )}
          <form onSubmit={submit} className="space-y-4 px-5 py-5" noValidate>
            {mode === "create" ? <p className="text-sm text-muted-foreground">{search.email ? t("auth.invited") : t("auth.inviteOnly")}</p> : null}
            {notice ? (
              <p role="status" className="border border-safe bg-safe-soft px-3 py-2 text-sm">
                {t(notice)}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="border border-act bg-act-soft px-3 py-2 text-sm">
                {t(error)}
              </p>
            ) : null}
            {mode === "create" ? (
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("auth.displayName")}</Label>
                <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="h-12" />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" />
            </div>
            {mode !== "forgot" ? (
              <div className="space-y-1.5">
                <Label htmlFor="password">{t("auth.password")}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={show ? "text" : "password"}
                    autoComplete={mode === "create" ? "new-password" : "current-password"}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-describedby="password-hint"
                    className="h-12 pr-12"
                  />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-label={t(show ? "auth.hidePassword" : "auth.showPassword")} aria-pressed={show} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted-foreground hover:text-foreground">
                    {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </button>
                </div>
                <p id="password-hint" className="text-xs text-muted-foreground">
                  {t("auth.minLength")}
                </p>
              </div>
            ) : null}
            <Button type="submit" disabled={busy} className="h-12 w-full">
              {busy ? t("common.loading") : t(mode === "signin" ? "auth.signIn" : mode === "create" ? "auth.createAccount" : "auth.sendReset")}
            </Button>
            {mode === "signin" ? (
              <button type="button" onClick={() => setMode("forgot")} className="h-12 w-full text-sm font-medium text-primary underline underline-offset-4">
                {t("auth.forgot")}
              </button>
            ) : null}
            {mode === "forgot" ? (
              <button type="button" onClick={() => setMode("signin")} className="h-12 w-full text-sm font-medium text-primary underline underline-offset-4">
                {t("auth.backToSignIn")}
              </button>
            ) : null}
          </form>
        </section>
      </main>
    </div>
  );
}
