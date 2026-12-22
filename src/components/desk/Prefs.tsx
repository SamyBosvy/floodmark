import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/use-theme";
import { useI18n, type Locale } from "@/i18n";
import { cn } from "@/lib/utils";

export function LanguageSwitch({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  const item = (l: Locale, short: string, label: string) => (
    <button
      type="button"
      lang={l}
      aria-pressed={locale === l}
      aria-label={label}
      onClick={() => setLocale(l)}
      className={cn("tap min-w-11 px-2.5 text-sm font-medium", locale === l ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent")}
    >
      {short}
    </button>
  );
  return (
    <div role="group" aria-label={t("common.language")} className={cn("inline-flex border", className)}>
      {item("en", "EN", t("common.english"))}
      {item("fr", "FR", t("common.french"))}
    </div>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`${t("common.theme")}: ${t(next === "dark" ? "common.dark" : "common.light")}`}
      className={cn("tap inline-flex min-w-11 items-center justify-center gap-2 border bg-card px-2.5 text-sm hover:bg-accent", className)}
    >
      {theme === "dark" ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
      <span className="hidden lg:inline">{t(next === "dark" ? "common.dark" : "common.light")}</span>
    </button>
  );
}
