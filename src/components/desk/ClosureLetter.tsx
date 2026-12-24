import { translate, type Locale } from "@/i18n";
import type { Closure, Letter } from "@/lib/desk/closure-log";
import type { MerchantView } from "@/lib/desk/portfolio";
import { eur } from "@/lib/format";
import { CLOSURE_RULES, closingSchedule, isImmediate, lastDispute } from "@/lib/risk";

/** What a letter needs. A plan that is still being written has all of it, so its letter can be read before anyone signs it. */
export type LetterSource = Pick<Closure, "ground" | "lastDay" | "lastDelivery" | "match" | "figures" | "lang">;

const longDate = (iso: string, lang: Locale) => new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-IE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const letterTitle = (letter: Letter, lang: Locale) => translate(lang, `closure.letter.${letter}.name`);

/**
 * The letter in the merchant's language, whatever language the desk is read in. Where fraud is suspected it gives no
 * reason and never mentions a report or a list: telling the merchant could be an offence.
 */
export function ClosureLetter({ c, v, letter, on, amount = 0, released = 0 }: { c: LetterSource; v: MerchantView; letter: Letter; on: string; amount?: number; released?: number }) {
  const t = (key: string, vars?: Record<string, string | number>) => translate(c.lang, `closure.letter.${key}`, vars);
  const date = (iso: string) => longDate(iso, c.lang);
  const money = (x: number) => eur(x, c.lang);
  const now = isImmediate(c.ground);
  const steps = closingSchedule(c.figures, c).filter((s) => s.release > 0);
  const end = lastDispute(c);
  const left = Math.max(0, c.figures.reserve - released);
  const next = steps.find((s) => s.on > on);
  const section = "mt-4 font-semibold";
  const p = "mt-1.5";
  return (
    <div lang={c.lang} className="leading-relaxed">
      <p className="mt-4">{v.m.name}</p>
      <p>{date(on)}</p>
      <p className="mt-4 text-base font-semibold leading-snug">{t(letter === "notice" ? (now ? "notice.subjectNow" : "notice.subject") : `${letter}.subject`, { date: date(c.lastDay), amount: money(amount) })}</p>
      <p className="mt-4">{t("hello")}</p>
      {letter === "notice" ? (
        <>
          <p className={p}>{t(now ? "notice.now" : "notice.later", { date: date(c.lastDay) })}</p>
          <p className={p}>
            {t(`why.${c.ground}`)} {c.ground === "leaving" ? "" : t("people")}
          </p>
          <h2 className={section}>{t("notice.moneyTitle")}</h2>
          {c.figures.reserve > 0 ? (
            <>
              <p className={p}>{t("notice.money", { amount: money(c.figures.reserve), days: CLOSURE_RULES.disputeDays, date: date(c.lastDelivery) })}</p>
              {steps.length ? (
                <table className="mt-2 w-full max-w-md text-left">
                  <tbody className="divide-y border-y">
                    {steps.map((s) => (
                      <tr key={s.on}>
                        <td className="py-1">{date(s.on)}</td>
                        <td className="num py-1 text-right">{money(s.release)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <p className={p}>{t("notice.held")}</p>
            </>
          ) : (
            <p className={p}>{t("notice.noReserve", { date: date(end) })}</p>
          )}
          {c.figures.negativeBalance > 0 ? <p className={p}>{t("notice.debt", { amount: money(c.figures.negativeBalance) })}</p> : null}
          <h2 className={section}>{t("notice.doTitle")}</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>{t("notice.deliver")}</li>
            <li>{t("notice.refund")}</li>
            <li>{t("notice.disputes", { date: date(end) })}</li>
            {now ? null : <li>{t("notice.other", { date: date(c.lastDay) })}</li>}
          </ul>
          {c.match && c.ground !== "fraud" ? (
            <>
              <h2 className={section}>{t("notice.matchTitle")}</h2>
              <p className={p}>{t("notice.match")}</p>
            </>
          ) : null}
        </>
      ) : letter === "release" ? (
        <>
          <p className={p}>{t("release.paid", { amount: money(amount) })}</p>
          <p className={p}>{left > 0 ? `${t("release.left", { amount: money(left) })} ${t(next ? "release.next" : "release.open", next ? { date: date(next.on) } : {})}` : t("release.nothing")}</p>
          {left > 0 && c.figures.negativeBalance > 0 ? <p className={p}>{t("release.debt", { amount: money(Math.min(left, c.figures.negativeBalance)) })}</p> : null}
          <p className={p}>{t("notice.refund")}</p>
        </>
      ) : (
        <>
          <p className={p}>{t("final.closed", { date: date(end) })}</p>
          <p className={p}>{released > 0 ? t("final.released", { amount: money(released) }) : t("final.none")}</p>
          {left > 0 && c.figures.negativeBalance > 0 ? <p className={p}>{t("final.kept", { amount: money(Math.min(left, c.figures.negativeBalance)) })}</p> : null}
          <p className={p}>{t("final.records")}</p>
        </>
      )}
      <h2 className={section}>{t("complainTitle")}</h2>
      <p className={p}>
        {t("complain", { days: CLOSURE_RULES.complaintBusinessDays })} {t(v.m.country === "IE" ? "adrIE" : "adr")}
      </p>
      <p className="mt-4">{t("bye")}</p>
      <p className="font-medium">{t("sign")}</p>
    </div>
  );
}
