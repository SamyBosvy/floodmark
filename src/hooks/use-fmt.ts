import { useMemo } from "react";
import { useI18n } from "@/i18n";
import * as f from "@/lib/format";

/** Number and date formatting in the reader's language. */
export function useFmt() {
  const { locale, t } = useI18n();
  return useMemo(() => {
    const rel = (iso: string, today = f.todayUtc()) => {
      const n = f.diffDays(iso, today);
      if (n === 0) return t("common.today");
      if (n === 1) return t("common.tomorrow");
      if (n === -1) return t("common.yesterday");
      return n > 0 ? t("common.inDays", { n }) : t("common.daysAgo", { n: -n });
    };
    return {
      eur: (v: number, d = 0) => f.eur(v, locale, d),
      pct: (v: number, d = 0) => f.pct(v, locale, d),
      num: (v: number, d = 0) => f.num(v, locale, d),
      date: (iso: string | null | undefined) => f.date(iso, locale),
      dateTime: (iso: string | null | undefined) => f.dateTime(iso, locale),
      time: (iso: string) => f.time(iso),
      monthShort: (iso: string) => f.monthShort(iso, locale),
      month: (iso: string) => f.monthName(iso, locale),
      days: (n: number) => (n === 1 ? t("common.day") : t("common.days", { n })),
      rel,
    };
  }, [locale, t]);
}
