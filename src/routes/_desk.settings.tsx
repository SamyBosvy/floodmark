import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { strToU8, zipSync } from "fflate";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, Panel, Tag } from "@/components/desk/bits";
import { InstallButton } from "@/components/desk/InstallButton";
import { LanguageSwitch, ThemeToggle } from "@/components/desk/Prefs";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { logExportFn, proposeSettingFn, reviewSettingFn } from "@/lib/desk/desk.functions";
import { fetchAll } from "@/lib/desk/load";
import { portfolioQuery, settingChangesQuery, startLoading } from "@/lib/desk/queries";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { SettingChangeRow, SettingRow } from "@/lib/desk/types";
import { downloadBlob, toCsv } from "@/lib/download";

export const Route = createFileRoute("/_desk/settings")({
  head: () => ({ meta: [{ title: `${en.settings.title} · ${en.app.name}` }, { name: "description", content: en.settings.lead }] }),
  loader: ({ context }) => startLoading(context.queryClient, context.desk.workspaceId, [portfolioQuery, settingChangesQuery]),
  component: SettingsPage,
});

const GROUPS: Array<{ id: "coverage" | "pd" | "scheme" | "northwind" | "other"; match: (s: SettingRow) => boolean }> = [
  { id: "scheme", match: (s) => s.kind === "scheme_rule" },
  { id: "northwind", match: (s) => s.key.startsWith("nw_") },
  { id: "coverage", match: (s) => s.key.startsWith("coverage_") },
  { id: "pd", match: (s) => s.key.startsWith("pd_") },
  { id: "other", match: () => true },
];
/** Tables in the export, with the column that scopes them to the workspace and a unique column to page by. */
const EXPORT_TABLES = [
  { name: "merchants", scope: "workspace_id", order: "id" },
  { name: "daily_totals", scope: "workspace_id", order: "id" },
  { name: "disputes", scope: "workspace_id", order: "id" },
  { name: "evidence", scope: "workspace_id", order: "id" },
  { name: "reserves", scope: "workspace_id", order: "id" },
  { name: "score_results", scope: "workspace_id", order: "id" },
  { name: "decisions", scope: "workspace_id", order: "id" },
  { name: "ai_drafts", scope: "workspace_id", order: "id" },
  { name: "audit_events", scope: "workspace_id", order: "id" },
  { name: "setting_changes", scope: "workspace_id", order: "id" },
  { name: "settings", scope: "workspace_id", order: "key" },
  { name: "profiles", scope: "workspace_id", order: "id" },
  { name: "allowed_emails", scope: null, order: "email" },
  { name: "user_roles", scope: null, order: "id" },
] as const;

/** A source may end with the address of the page it was read on. */
function Source({ text }: { text: string }) {
  const { t } = useI18n();
  const [words, url] = text.split(/ (?=https:\/\/\S+$)/);
  return (
    <>
      {words}{" "}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
          {t("settings.openSource")}
        </a>
      ) : null}
    </>
  );
}

function SettingsPage() {
  const desk = useDesk();
  const can = permissions(desk);
  const { t, td } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const propose = useServerFn(proposeSettingFn);
  const review = useServerFn(reviewSettingFn);
  const logExport = useServerFn(logExportFn);
  const { data: p } = useSuspenseQuery(portfolioQuery(desk.workspaceId));
  const { data: changes } = useSuspenseQuery(settingChangesQuery(desk.workspaceId));
  const [editing, setEditing] = useState<SettingRow | null>(null);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewReason, setReviewReason] = useState<Record<string, string>>({});
  const [exporting, setExporting] = useState<string | null>(null);

  const show = (s: SettingRow, value = s.value) => (s.unit === "pct" ? f.pct(value, value < 0.1 ? 2 : 0) : s.unit === "days" ? f.days(value) : s.unit === "x" ? `${f.num(value, 1)}×` : f.num(value));
  const decide = async (c: SettingChangeRow, approve: boolean) => {
    setBusy(true);
    const own = c.maker_id === desk.userId;
    await act(() => review({ data: { id: c.id, approve, reason: reviewReason[c.id] ?? "" } }), { success: t(approve ? "settings.changeApproved" : "settings.changeRejected"), demoChecks: own ? [{ code: "same_person", detail: {} }] : [] });
    setBusy(false);
  };
  const taken = new Set<string>();
  const grouped = GROUPS.map((g) => {
    const rows = p.settings.filter((s) => !taken.has(s.key) && g.match(s)).sort((a, b) => a.key.localeCompare(b.key));
    rows.forEach((s) => taken.add(s.key));
    return { id: g.id, rows };
  });

  const saveSetting = async () => {
    if (!editing) return;
    const n = Number(value.replace(",", "."));
    if (!Number.isFinite(n) || n < 0) return void toast.error(t("errors.validation"));
    setBusy(true);
    const done = await act(() => propose({ data: { key: editing.key, value: editing.unit === "pct" ? n / 100 : n, reason } }), { success: t("settings.saved") });
    setBusy(false);
    if (done !== null) setEditing(null);
  };

  const runExport = async (format: "json" | "csv") => {
    if (desk.mode === "demo") return void toast.info(t("app.demoReadOnly"));
    setBusy(true);
    try {
      const out: Record<string, Record<string, unknown>[]> = {};
      for (const table of EXPORT_TABLES) {
        setExporting(table.name);
        out[table.name] = await fetchAll<Record<string, unknown>>((from, to) => {
          // The table name varies at run time, so this read is not typed per table.
          const q = (supabase as unknown as SupabaseClient).from(table.name).select("*");
          return (table.scope ? q.eq(table.scope, desk.workspaceId) : q).order(table.order).range(from, to);
        });
      }
      const logged = await logExport({ data: { format } });
      if (!logged.ok) throw new Error("export not logged");
      if (format === "json") {
        downloadBlob(`floodmark-export-${p.today}.json`, new Blob([JSON.stringify({ exported_at: new Date().toISOString(), workspace_id: desk.workspaceId, tables: out })], { type: "application/json" }));
      } else {
        const files: Record<string, Uint8Array> = {};
        for (const [name, rows] of Object.entries(out)) {
          const header = rows[0] ? Object.keys(rows[0]) : [];
          files[`${name}.csv`] = strToU8(toCsv(header, rows.map((r) => header.map((h) => (typeof r[h] === "object" && r[h] !== null ? JSON.stringify(r[h]) : (r[h] as string | number | boolean | null))))));
        }
        const zipped = zipSync(files);
        downloadBlob(`floodmark-export-${p.today}.zip`, new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }));
      }
      toast.success(t("settings.exportDone"));
    } catch {
      toast.error(t("settings.exportFailed"));
    } finally {
      setExporting(null);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={t("settings.title")} lead={t("settings.lead")} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t("settings.preferences")}>
          <div className="space-y-4 px-4 py-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">{t("common.language")}</span>
              <LanguageSwitch />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">{t("common.theme")}</span>
              <ThemeToggle />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">{t("settings.install")}</span>
              <InstallButton />
            </div>
            <p className="border-t pt-3 text-sm text-muted-foreground">
              {t("settings.signedInAs", { name: desk.name })} · {t(`roles.${desk.roleLabel}`)}
            </p>
          </div>
        </Panel>
        <Panel title={t("settings.privacyTitle")}>
          <div className="space-y-4 px-4 py-4">
            <p className="text-sm">{t("settings.privacyNote")}</p>
            <p className="text-sm text-muted-foreground">{t("app.simulator")}</p>
            {can.owner ? (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">{t("settings.exportTitle")}</h3>
                <p className="text-sm text-muted-foreground">{t("settings.exportBody")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="tap" disabled={busy} onClick={() => runExport("json")}>
                    {t("settings.exportJson")}
                  </Button>
                  <Button type="button" variant="outline" className="tap" disabled={busy} onClick={() => runExport("csv")}>
                    {t("settings.exportCsv")}
                  </Button>
                </div>
                {exporting ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {t("settings.exporting", { table: exporting })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </Panel>
      </div>

      <h2 className="mb-1 mt-8 text-base font-semibold">{t("settings.thresholds")}</h2>
      {!can.review ? <p className="mb-3 text-sm text-muted-foreground">{t("settings.ownerOnly")}</p> : null}
      {changes.length ? (
        <Panel className="mb-6" title={t("settings.pendingTitle")} hint={t("settings.pendingHint")}>
          <ul className="divide-y">
            {changes.map((c) => {
              const s = p.settings.find((x) => x.key === c.key);
              const own = c.maker_id === desk.userId;
              return (
                <li key={c.id} className="space-y-2 px-4 py-3 text-sm">
                  <p className="font-medium">
                    {td(`settings.key.${c.key}`)}: <span className="num">{s ? `${show(s, c.old_value)} → ${show(s, c.new_value)}` : `${c.old_value} → ${c.new_value}`}</span>
                  </p>
                  <p>{c.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.maker_name} · {f.dateTime(c.created_at)}
                  </p>
                  {own ? <p className="text-xs">{t("block.same_person")}</p> : null}
                  {can.review && !own ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input aria-label={t("decisions.reviewReason")} placeholder={t("decisions.reviewReasonPlaceholder")} value={reviewReason[c.id] ?? ""} onChange={(e) => setReviewReason((r) => ({ ...r, [c.id]: e.target.value }))} maxLength={500} className="tap sm:max-w-md" />
                      <div className="flex gap-2">
                        <Button type="button" className="tap" disabled={busy || (reviewReason[c.id] ?? "").trim().length < 3} onClick={() => decide(c, true)}>
                          {t("decisions.approve")}
                        </Button>
                        <Button type="button" variant="outline" className="tap" disabled={busy || (reviewReason[c.id] ?? "").trim().length < 3} onClick={() => decide(c, false)}>
                          {t("decisions.reject")}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}
      <div className="space-y-6">
        {grouped
          .filter((g) => g.rows.length > 0)
          .map((g) => (
            <Panel key={g.id} title={t(`settings.group.${g.id}`)}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-left text-sm">
                  <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">{t("settings.col.name")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("settings.col.value")}</th>
                      <th className="px-4 py-2 font-medium">{t("settings.col.kind")}</th>
                      <th className="px-4 py-2 font-medium">{t("settings.col.source")}</th>
                      <th className="px-4 py-2 font-medium">{t("settings.col.checked")}</th>
                      {can.review ? <th className="px-4 py-2" /> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {g.rows.map((s) => (
                      <tr key={s.key} className="align-top">
                        <td className="px-4 py-2">{td(`settings.key.${s.key}`)}</td>
                        <td className="num px-4 py-2 text-right font-medium">{show(s)}</td>
                        <td className="px-4 py-2">
                          <Tag level={s.kind === "scheme_rule" ? "neutral" : "watch"}>{t(s.kind === "scheme_rule" ? "common.schemeRule" : "common.assumption")}</Tag>
                        </td>
                        <td className="max-w-72 px-4 py-2 text-xs text-muted-foreground">
                          <Source text={s.source} />
                          {s.key.startsWith("pd_") ? <span className="block font-medium text-foreground">{t("common.pdNote")}</span> : null}
                        </td>
                        <td className="num whitespace-nowrap px-4 py-2 text-xs">{f.date(s.checked_on)}</td>
                        {can.review ? (
                          <td className="px-4 py-1 text-right">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="tap"
                              disabled={changes.some((c) => c.key === s.key)}
                              onClick={() => {
                                setEditing(s);
                                setValue(String(s.unit === "pct" ? Math.round(s.value * 10000) / 100 : s.value));
                                setReason("");
                              }}
                            >
                              {t("settings.edit")}
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ))}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.editTitle")}</DialogTitle>
            <DialogDescription>{editing ? td(`settings.key.${editing.key}`) : ""}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="set-value">
                {t("settings.newValue")}
                {editing?.unit === "pct" ? " (%)" : ""}
              </Label>
              <Input id="set-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="num h-12" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="set-reason">{t("settings.changeReason")}</Label>
              <Textarea id="set-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="button" className="h-12" disabled={busy || reason.trim().length < 3} onClick={saveSetting}>
              {t("settings.propose")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
