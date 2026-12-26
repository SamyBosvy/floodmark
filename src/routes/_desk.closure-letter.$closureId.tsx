import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Missing } from "@/components/desk/bits";
import { ClosureLetter, letterTitle } from "@/components/desk/ClosureLetter";
import { Paper } from "@/components/desk/Paper";
import { translate, useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { LETTERS, closuresOf, releasedSoFar, withReserveOf } from "@/lib/desk/closure-log";
import { auditQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";

export const Route = createFileRoute("/_desk/closure-letter/$closureId")({
  validateSearch: z.object({ letter: z.string().optional(), on: z.string().optional(), n: z.number().optional().catch(undefined) }),
  head: () => ({ meta: [{ title: `${en.closure.letters} · ${en.app.name}` }, { name: "description", content: en.closure.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery]),
  component: LetterPage,
});

function LetterPage() {
  const { closureId } = Route.useParams();
  const search = Route.useSearch();
  const desk = useDesk();
  const { t } = useI18n();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const planned = closuresOf(audit).find((x) => x.id === closureId);
  const v = p.merchants.find((x) => x.m.id === planned?.merchantId);
  const letter = LETTERS.find((x) => x === search.letter) ?? "notice";
  const release = letter === "release" ? planned?.releases[search.n ?? 0] : undefined;
  if (!planned || !v || (letter === "release" && !release)) {
    return (
      <Missing back={<Link to="/closures">{t("nav.closures")}</Link>}>{t("closure.notFound")}</Missing>
    );
  }
  const mark = letter === "release" ? release : planned.sent[letter];
  const on = mark?.on ?? (search.on && /^\d{4}-\d{2}-\d{2}$/.test(search.on) ? search.on : p.today);
  const released = letter === "release" ? planned.releases.slice(0, (search.n ?? 0) + 1).reduce((s, r) => s + r.amount, 0) : releasedSoFar(planned);
  // A letter that went out keeps the amounts it was sent with.
  const now = withReserveOf(planned, v, on);
  const c = { ...now, figures: { ...now.figures, reserve: release ? release.left + released : letter !== "release" ? (planned.sent[letter]?.reserve ?? now.figures.reserve) : now.figures.reserve } };
  return (
    <Paper
      file={`Floodmark ${letterTitle(letter, c.lang)} ${v.m.name}`}
      title={letterTitle(letter, c.lang)}
      back={
        <Link to="/closures" search={{ c: c.id, ...(on > p.today ? { on } : {}) }} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {t("closure.title")}
        </Link>
      }
      corner={c.decision?.approved && !c.cancelled ? null : <p className="font-semibold text-act">{t("closure.draft")}</p>}
    >
      <ClosureLetter c={c} v={v} letter={letter} on={on} amount={release?.amount ?? 0} released={released} />
      <footer className="mt-6 border-t pt-2 text-xs text-muted-foreground">{translate(c.lang, "app.simulator")}</footer>
    </Paper>
  );
}
