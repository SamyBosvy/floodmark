import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Empty, PageHeader, Panel } from "@/components/desk/bits";
import { AuditTimeline } from "@/components/desk/AuditTimeline";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { downloadText, toCsv } from "@/lib/download";
import { auditQuery, decisionsQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_desk/audit")({
  validateSearch: z.object({ group: z.string().optional(), actor: z.string().optional(), merchant: z.string().optional(), from: z.string().optional(), to: z.string().optional() }),
  head: () => ({ meta: [{ title: `${en.audit.title} · ${en.app.name}` }, { name: "description", content: en.audit.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, auditQuery, decisionsQuery]),
  component: AuditPage,
});

const GROUPS = {
  decision: (a: string) => a.startsWith("decision.") && a !== "decision.blocked",
  block: (a: string) => a === "decision.blocked",
  ai: (a: string) => a.startsWith("ai_draft."),
  setting: (a: string) => a.startsWith("setting."),
  access: (a: string) => a.startsWith("access.") || a.startsWith("export."),
  task: (a: string) => a.startsWith("task.") || a.startsWith("note."),
  scam: (a: string) => a.startsWith("scam."),
  remediation: (a: string) => a.startsWith("remediation."),
  closure: (a: string) => a.startsWith("closure."),
  credit: (a: string) => a.startsWith("credit."),
  review: (a: string) => a.startsWith("review."),
  quality: (a: string) => a.startsWith("quality."),
  dispute: (a: string) => a.startsWith("dispute."),
  score: (a: string) => a.startsWith("score."),
} as const;
type Group = keyof typeof GROUPS;
const LIMIT = 300;

function AuditPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: audit } = useSuspenseQuery(auditQuery(desk.workspaceId));
  const { data: decisions } = useSuspenseQuery(decisionsQuery(desk.workspaceId));
  const decisionIds = new Map(decisions.map((d) => [d.ref, d.id]));
  const names = new Map(p.merchants.map((v) => [v.m.id, v.m.name]));
  const group = search.group && search.group in GROUPS ? (search.group as Group) : undefined;
  const actors = Array.from(new Set(audit.map((a) => a.actor_name))).sort();
  const merchants = Array.from(new Set(audit.map((a) => a.merchant_id).filter((x): x is string => Boolean(x))))
    .map((id) => ({ id, name: names.get(id) ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // The groups count what the other filters leave, so a count says what choosing that group would show.
  const base = audit.filter(
    (a) => (!search.actor || a.actor_name === search.actor) && (!search.merchant || a.merchant_id === search.merchant) && (!search.from || a.at.slice(0, 10) >= search.from) && (!search.to || a.at.slice(0, 10) <= search.to),
  );
  const rows = group ? base.filter((a) => GROUPS[group](a.action)) : base;
  const groups = (Object.keys(GROUPS) as Group[]).map((g) => ({ g, n: base.filter((a) => GROUPS[g](a.action)).length })).filter((x) => x.n > 0 || x.g === group);
  const set = (patch: Record<string, string | undefined>) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });
  const filtered = Boolean(group || search.actor || search.merchant || search.from || search.to);

  const exportCsv = () => {
    try {
      downloadText(
        `floodmark-audit-${p.today}.csv`,
        toCsv(
          ["when_utc", "who", "role", "action", "entity", "entity_id", "merchant", "before", "after", "reason"],
          rows.map((a) => [a.at, a.actor_name, a.actor_role, a.action, a.entity, a.entity_id, a.merchant_id ? (names.get(a.merchant_id) ?? a.merchant_id) : "", a.before === null ? "" : JSON.stringify(a.before), a.after === null ? "" : JSON.stringify(a.after), a.reason]),
        ),
        "text/csv",
      );
    } catch {
      toast.error(t("settings.exportFailed"));
    }
  };

  return (
    <>
      <PageHeader
        title={t("audit.title")}
        lead={t("audit.lead")}
        actions={
          <Button type="button" variant="outline" className="tap" onClick={exportCsv}>
            {t("common.exportCsv")}
          </Button>
        }
      />
      <div role="group" aria-label={t("audit.filterAction")} className="mb-4 flex flex-wrap gap-2">
        {[{ g: undefined, n: base.length }, ...groups].map(({ g, n }) => (
          <button
            key={g ?? "all"}
            type="button"
            aria-pressed={group === g}
            onClick={() => set({ group: g })}
            className={cn("tap border px-3 text-sm font-medium", group === g ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
          >
            {g ? t(`audit.group.${g}`) : t("common.all")} <span className="num ml-1 text-xs font-normal">{n}</span>
          </button>
        ))}
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="f-actor">{t("audit.filterActor")}</Label>
          <Select value={search.actor ?? "all"} onValueChange={(v) => set({ actor: v === "all" ? undefined : v })}>
            <SelectTrigger id="f-actor" className="tap bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.all")}</SelectItem>
              {actors.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-merchant">{t("audit.filterMerchant")}</Label>
          <Select value={search.merchant ?? "all"} onValueChange={(v) => set({ merchant: v === "all" ? undefined : v })}>
            <SelectTrigger id="f-merchant" className="tap bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.all")}</SelectItem>
              {merchants.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-from">{t("audit.filterFrom")}</Label>
          <Input id="f-from" type="date" value={search.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} className="tap bg-card" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-to">{t("audit.filterTo")}</Label>
          <Input id="f-to" type="date" value={search.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} className="tap bg-card" />
        </div>
      </div>
      <Panel
        title={t("audit.count", { n: rows.length })}
        hint={`${t("audit.appendOnly")} ${t("app.utcNote")}`}
        actions={
          filtered ? (
            <button type="button" onClick={() => navigate({ to: ".", search: {}, replace: true })} className="min-h-11 text-sm font-medium text-primary underline underline-offset-4">
              {t("audit.clear")}
            </button>
          ) : undefined
        }
      >
        {rows.length === 0 ? <Empty>{t("common.noRows")}</Empty> : <div data-tour="log"><AuditTimeline rows={rows.slice(0, LIMIT)} merchantName={(id) => names.get(id)} decisionId={(ref) => decisionIds.get(ref)} /></div>}
        {rows.length > LIMIT ? <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("common.showing", { n: LIMIT, total: rows.length })}</p> : null}
      </Panel>
    </>
  );
}
