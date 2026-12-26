import type { Locale } from "@/i18n";

const TAG: Record<Locale, string> = { en: "en-IE", fr: "fr-FR" };

export function eur(v: number, locale: Locale, decimals = 0): string {
  return new Intl.NumberFormat(TAG[locale], { style: "currency", currency: "EUR", minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
}
export function pct(v: number, locale: Locale, decimals = 0): string {
  return new Intl.NumberFormat(TAG[locale], { style: "percent", minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
}
/** A percentage with only the decimals it needs: 10%, 12.5%, 0.65%. */
export function share(v: number, locale: Locale, most = 2): string {
  return new Intl.NumberFormat(TAG[locale], { style: "percent", maximumFractionDigits: most }).format(v);
}
/** A limit or a change to one: small ratios keep two decimals so they line up (1.00% → 0.90%), larger ones only what they need. */
export const rate = (v: number, locale: Locale): string => (v > 0 && v < 0.1 ? pct(v, locale, 2) : share(v, locale));
export function num(v: number, locale: Locale, decimals = 0): string {
  return new Intl.NumberFormat(TAG[locale], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
}
/** Text for searching: no accents, no capitals. */
export const plainText = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A calendar date (YYYY-MM-DD or a timestamp), shown in UTC. */
export function date(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "–";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return new Intl.DateTimeFormat(TAG[locale], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
}
export function dateTime(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "–";
  return new Intl.DateTimeFormat(TAG[locale], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso));
}
/** Hours and minutes, in UTC. */
export function time(iso: string): string {
  return iso.slice(11, 16);
}
/** A month under a chart column, where a full name would not fit. */
export const monthShort = (iso: string, locale: Locale): string => new Intl.DateTimeFormat(TAG[locale], { month: "short", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export function monthName(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(TAG[locale], { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}
/** Today's date in UTC, the clock the database uses. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)) / 86400000);
}
