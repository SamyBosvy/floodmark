import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Ban, ShieldAlert, DoorClosed, TrendingDown, BadgeCheck, CalendarCheck, Check, ClipboardCheck, Download, FilePlus, Gavel, Landmark, KeyRound, ListTodo, Paperclip, Pencil, Send, SlidersHorizontal, Sparkles, StickyNote, Undo2, X, type LucideIcon } from "lucide-react";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { AuditRow } from "@/lib/desk/types";
import type { Level } from "@/lib/risk";
import { cn } from "@/lib/utils";
import { useAuditChange } from "./parts";

/** Colour says how it went; the icon and the sentence say what it was. */
const LOOK: Record<string, [LucideIcon, Level | "neutral"]> = {
  "decision.created": [FilePlus, "neutral"],
  "decision.updated": [Pencil, "neutral"],
  "decision.submitted": [Send, "neutral"],
  "decision.approved": [Check, "safe"],
  "decision.returned": [Undo2, "watch"],
  "decision.rejected": [X, "act"],
  "decision.blocked": [Ban, "act"],
  "score.override_proposed": [Send, "neutral"],
  "score.override_approved": [Check, "safe"],
  "ai_draft.created": [Sparkles, "neutral"],
  "ai_draft.accepted": [Check, "safe"],
  "ai_draft.edited": [Pencil, "neutral"],
  "ai_draft.rejected": [X, "act"],
  "setting.changed": [SlidersHorizontal, "neutral"],
  "setting.proposed": [SlidersHorizontal, "watch"],
  "setting.approved": [Check, "safe"],
  "setting.rejected": [X, "act"],
  "review.completed": [CalendarCheck, "safe"],
  "note.added": [StickyNote, "neutral"],
  "task.added": [ListTodo, "neutral"],
  "task.changed": [Pencil, "neutral"],
  "task.done": [Check, "safe"],
  "dispute.sent": [Send, "safe"],
  "dispute.step": [Gavel, "neutral"],
  "dispute.evidence_added": [Paperclip, "neutral"],
  "scam.opened": [ShieldAlert, "neutral"],
  "scam.set_aside": [X, "neutral"],
  "scam.started": [ShieldAlert, "neutral"],
  "scam.finding": [ClipboardCheck, "neutral"],
  "scam.confirmed": [Check, "neutral"],
  "scam.returned": [Undo2, "neutral"],
  "scam.blocked": [Ban, "neutral"],
  "remediation.started": [TrendingDown, "neutral"],
  "remediation.measure": [Check, "neutral"],
  "remediation.ended": [TrendingDown, "neutral"],
  "closure.planned": [DoorClosed, "neutral"],
  "closure.approved": [Check, "safe"],
  "closure.returned": [Undo2, "watch"],
  "closure.cancelled": [X, "neutral"],
  "closure.sent": [Send, "neutral"],
  "closure.match": [ListTodo, "watch"],
  "closure.released": [Check, "safe"],
  "credit.submitted": [Landmark, "neutral"],
  "credit.decided": [Gavel, "neutral"],
  "quality.scored": [ClipboardCheck, "neutral"],
  "quality.agreed": [BadgeCheck, "safe"],
  "access.revoked": [KeyRound, "act"],
  "export.run": [Download, "neutral"],
};
const DOT: Record<Level | "neutral", string> = {
  safe: "border-safe bg-safe-soft text-safe",
  watch: "border-watch bg-watch-soft text-watch",
  act: "border-act bg-act-soft text-act",
  neutral: "border-border bg-card text-muted-foreground",
};

/** Entries of one day together, in the order they were given. */
export function byDay(rows: readonly AuditRow[]): Array<{ day: string; rows: AuditRow[] }> {
  const out: Array<{ day: string; rows: AuditRow[] }> = [];
  for (const r of rows) {
    const day = r.at.slice(0, 10);
    const last = out.at(-1);
    if (last?.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

interface Props {
  rows: AuditRow[];
  /** With a name, an entry says which merchant it concerns and links to it. */
  merchantName?: (id: string) => string | undefined;
  /** With an id, a decision's reference opens the decision. */
  decisionId?: (ref: string) => string | undefined;
}

/** The log as it happened: day by day, one plain sentence per entry, then what changed and why. */
export function AuditTimeline({ rows, merchantName, decisionId }: Props) {
  const { t, td } = useI18n();
  const f = useFmt();
  const changes = useAuditChange();

  const subject = (r: AuditRow): ReactNode => {
    const after = (typeof r.after === "object" && r.after !== null ? r.after : {}) as Record<string, unknown>;
    if (r.entity === "setting") return <span className="font-medium">“{td(`settings.key.${r.entity_id}`)}”</span>;
    if (r.entity === "ai_draft") return typeof after["kind"] === "string" ? td(`audit.draft.${after["kind"]}`) : t("audit.draft.any");
    if (r.entity === "note") return t("audit.aNote");
    if (r.entity === "task") return <span className="font-medium">“{r.entity_id}”</span>;
    if (r.entity === "closure" || r.entity === "remediation" || r.entity === "scam") return <span className="font-medium">{r.entity_id}</span>;
    if (r.entity === "credit") return t("audit.aCredit");
    if (r.entity === "merchant") return t("audit.aReview");
    const ref = r.entity_id ?? "";
    const id = r.entity === "decision" || r.entity === "score" ? decisionId?.(ref) : undefined;
    return id ? (
      <Link to="/decisions" search={{ id, tab: "all" }} className="num font-medium underline underline-offset-4">
        {ref}
      </Link>
    ) : (
      <span className="num font-medium">{ref}</span>
    );
  };
  const sentence = (r: AuditRow): ReactNode => {
    const after = (typeof r.after === "object" && r.after !== null ? r.after : {}) as Record<string, unknown>;
    const attempted = r.action === "decision.blocked" ? `_${String(after["attempted"] ?? "submit")}` : "";
    const [before = "", rest = ""] = td(`audit.did.${r.action.replace(".", "_")}${attempted}`).split("{what}");
    const merchant = r.merchant_id && r.entity !== "closure" && r.entity !== "remediation" && r.entity !== "scam" ? merchantName?.(r.merchant_id) : undefined;
    return (
      <>
        <span className="font-semibold">{r.actor_name}</span> {before}
        {subject(r)}
        {merchant && r.merchant_id ? (
          <>
            {" "}
            (
            <Link to="/merchants/$merchantId" params={{ merchantId: r.merchant_id }} search={{ tab: "log" }} className="underline-offset-4 hover:underline">
              {merchant}
            </Link>
            )
          </>
        ) : null}
        {rest}
        .
      </>
    );
  };

  return (
    <div className="text-sm">
      {byDay(rows).map((d, i) => (
        <section key={`${d.day}-${i}`} aria-label={f.date(d.day)}>
          <h3 className="flex items-baseline justify-between border-b bg-muted px-4 py-1.5 text-xs font-semibold">
            <span>{f.date(d.day)}</span>
            <span className="font-normal text-muted-foreground">{t("audit.count", { n: d.rows.length })}</span>
          </h3>
          <ol>
            {d.rows.map((r) => {
              const [Icon, level] = LOOK[r.action] ?? [KeyRound, "neutral"];
              const lines = changes(r);
              return (
                <li key={r.id} className="group relative grid grid-cols-[2.75rem_1.75rem_minmax(0,1fr)] gap-x-3 px-4">
                  <span className="num pt-3.5 text-xs text-muted-foreground">{f.time(r.at)}</span>
                  <span className="relative flex justify-center" aria-hidden="true">
                    <span className="absolute inset-y-0 w-px bg-border group-first:top-3 group-last:bottom-auto group-last:h-3" />
                    <span className={cn("relative mt-2.5 flex size-7 items-center justify-center rounded-full border", DOT[level])}>
                      <Icon className="size-3.5" />
                    </span>
                  </span>
                  <div className="min-w-0 space-y-1 py-3">
                    <p className="break-words">
                      {sentence(r)} <span className="text-xs text-muted-foreground">{td(`roles.${r.actor_role}`)}</span>
                    </p>
                    {lines.map((x) => (
                      <p key={x} className={cn("break-words font-medium", level === "act" && r.action === "decision.blocked" && "text-act")}>
                        {x}
                      </p>
                    ))}
                    {r.reason ? (
                      <p className="max-w-4xl break-words border-l-2 pl-3 text-muted-foreground">
                        <span className="sr-only">{t("audit.col.reason")}: </span>
                        {r.reason}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
