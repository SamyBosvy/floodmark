import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en } from "./en";
import { fr } from "./fr";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export type Locale = "en" | "fr";
type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type Dictionary = Widen<typeof en>;

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
export type TKey = Leaves<typeof en>;

const DICTS: Record<Locale, Dictionary> = { en, fr };
const STORAGE_KEY = "fm.locale";

/** "{n|day|days}" picks the word for the number. In French, everything below two is singular. */
function isSingular(locale: Locale, v: string | number | undefined): boolean {
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d]/g, "") || NaN);
  return locale === "fr" ? n < 2 : n === 1;
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  let node: unknown = DICTS[locale];
  for (const part of splitKey(key)) {
    if (node && typeof node === "object" && part in node) node = (node as Record<string, unknown>)[part];
    else {
      node = undefined;
      break;
    }
  }
  if (typeof node !== "string") return key;
  if (!vars) return node;
  return node
    .replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (m, name: string, one: string, many: string) => (name in vars ? (isSingular(locale, vars[name]) ? one : many) : m))
    .replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Keys are dot paths; audit actions contain a dot themselves ("decision.created"), kept as one segment. */
function splitKey(key: string): string[] {
  if (key.startsWith("audit.action.")) return ["audit", "action", key.slice("audit.action.".length)];
  return key.split(".");
}

export type TFn = (key: TKey, vars?: Record<string, string | number>) => string;
/** For keys built at run time from data, such as a sector or a setting name. */
export type TDynamic = (key: string, vars?: Record<string, string | number>) => string;

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: TFn;
  td: TDynamic;
}
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  // English on the server and on first paint; the stored choice is applied after hydration.
  const [locale, setLocaleState] = useState<Locale>("en");
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === "fr" || stored === "en") setLocaleState(stored);
    } catch {
      // Storage can be blocked; English stays.
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    let active = true;
    const load = async (id: string) => {
      const { data, error } = await supabase.from("profiles").select("locale").eq("id", id).maybeSingle();
      if (active && !error && (data?.locale === "en" || data?.locale === "fr")) {
        setLocaleState(data.locale);
        try { window.localStorage.setItem(STORAGE_KEY, data.locale); } catch { /* choice still applies */ }
      }
    };
    void supabase.auth.getSession().then(({ data }) => { if (data.session) void load(data.session.user.id); });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) queueMicrotask(() => { void load(session.user.id); });
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    void (async () => {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!data.session) return; // Anonymous visitors retain a device preference, not a demo write.
      const { error } = await supabase.from("profiles").update({ locale: l }).eq("id", data.session.user.id).select("id").single();
      if (error) throw error;
    })().catch(() => toast.error(translate(l, "settings.languageSaveFailed")));
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // The choice still applies for this visit.
    }
  }, []);
  const value = useMemo<I18nValue>(() => {
    const td: TDynamic = (key, vars) => translate(locale, key, vars);
    return { locale, setLocale, t: td as TFn, td };
  }, [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
