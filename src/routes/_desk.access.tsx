import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Empty, PageHeader, PageLoading, Panel, Tag } from "@/components/desk/bits";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";
import { supabase } from "@/integrations/supabase/client";
import { changeRoleFn, inviteFn, setRevokedFn } from "@/lib/desk/desk.functions";
import { permissions, useDesk, useDeskAction } from "@/lib/desk/session";
import type { AppRole } from "@/lib/desk/types";

export const Route = createFileRoute("/_desk/access")({
  head: () => ({ meta: [{ title: `${en.access.title} · ${en.app.name}` }, { name: "description", content: en.access.lead }] }),
  component: AccessPage,
});

type Invitable = Exclude<AppRole, "owner">;
const ROLES: Invitable[] = ["risk_analyst", "risk_lead", "disputes_specialist", "viewer"];
interface Entry {
  email: string;
  role: AppRole;
  user_id: string | null;
  created_at: string;
  registered_at: string | null;
  revoked_at: string | null;
}

function AccessPage() {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const act = useDeskAction();
  const invite = useServerFn(inviteFn);
  const changeRole = useServerFn(changeRoleFn);
  const setRevoked = useServerFn(setRevokedFn);
  const allowed = permissions(desk).owner && desk.mode === "live";
  const list = useQuery({
    queryKey: ["access", desk.workspaceId],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase.from("allowed_emails").select("email, role, user_id, created_at, registered_at, revoked_at").order("created_at");
      if (error) throw new Error(error.message);
      return (data ?? []) as Entry[];
    },
  });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Invitable>("risk_analyst");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Entry | null>(null);

  if (!allowed) {
    return (
      <>
        <PageHeader title={t("access.title")} lead={t("access.lead")} />
        <Panel>
          <Empty>{t("access.ownerOnly")}</Empty>
        </Panel>
      </>
    );
  }
  const linkFor = (mail: string) => `${window.location.origin}/auth?mode=create&email=${encodeURIComponent(mail)}`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("common.copied"));
    } catch {
      toast.error(t("common.copyFailed"));
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLink(null);
    const done = await act(() => invite({ data: { email: email.trim().toLowerCase(), role } }), { success: (r) => t("access.invited", { email: r.email }) });
    setBusy(false);
    if (done) {
      setLink(linkFor(done.email));
      setEmail("");
    }
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };

  return (
    <>
      <PageHeader title={t("access.title")} lead={t("access.lead")} />
      <Panel title={t("access.inviteTitle")} hint={t("access.inviteLinkHint")}>
        <form onSubmit={submit} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="inv-email">{t("access.email")}</Label>
            <Input id="inv-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} className="tap" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-role">{t("access.role")}</Label>
            <Select value={role} onValueChange={(v) => setRole(v as Invitable)}>
              <SelectTrigger id="inv-role" className="tap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(`roles.${r}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="tap" disabled={busy || !email.trim()}>
            {t("access.invite")}
          </Button>
        </form>
        {link ? (
          <div className="border-t px-4 py-3">
            <Label htmlFor="inv-link">{t("access.inviteLink")}</Label>
            <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <Input id="inv-link" readOnly value={link} onFocus={(e) => e.target.select()} className="tap num text-xs" />
              <Button type="button" variant="outline" className="tap" onClick={() => copy(link)}>
                {t("common.copy")}
              </Button>
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel className="mt-6" title={t("nav.access")} hint={t("access.ownerNote")}>
        {list.isPending ? (
          <PageLoading />
        ) : list.isError ? (
          <div className="px-4 py-6 text-center text-sm">
            <p role="alert">{t("common.loadFailed")}</p>
            <Button type="button" variant="outline" className="tap mt-3" onClick={() => list.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : list.data.length === 0 ? (
          <Empty>{t("common.noRows")}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("access.col.email")}</th>
                  <th className="px-4 py-2 font-medium">{t("access.col.role")}</th>
                  <th className="px-4 py-2 font-medium">{t("access.col.state")}</th>
                  <th className="px-4 py-2 font-medium">{t("access.col.since")}</th>
                  <th className="px-4 py-2 font-medium">{t("access.col.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.data.map((e) => {
                  const owner = e.role === "owner";
                  const state = owner ? "owner" : e.revoked_at ? "revoked" : e.user_id ? "active" : "invited";
                  return (
                    <tr key={e.email}>
                      <td className="num px-4 py-2 text-xs">{e.email}</td>
                      <td className="px-4 py-2">
                        {owner ? (
                          t("roles.owner")
                        ) : (
                          <Select value={e.role} disabled={busy} onValueChange={(v) => run(() => act(() => changeRole({ data: { email: e.email, role: v as Invitable } }), { success: t("access.roleChanged") }))}>
                            <SelectTrigger className="tap w-48" aria-label={`${t("access.changeRole")}${f.colon}${e.email}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {t(`roles.${r}`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <Tag level={state === "active" || state === "owner" ? "safe" : state === "revoked" ? "act" : "watch"}>{t(`access.state.${state}`)}</Tag>
                      </td>
                      <td className="num whitespace-nowrap px-4 py-2 text-xs">{f.date(e.revoked_at ?? e.registered_at ?? e.created_at)}</td>
                      <td className="px-4 py-2">
                        {owner ? null : (
                          <div className="flex flex-wrap gap-2">
                            {!e.user_id && !e.revoked_at ? (
                              <Button type="button" variant="outline" size="sm" className="tap" onClick={() => copy(linkFor(e.email))}>
                                {t("access.copyLink")}
                              </Button>
                            ) : null}
                            {e.revoked_at ? (
                              <Button type="button" variant="outline" size="sm" className="tap" disabled={busy} onClick={() => run(() => act(() => setRevoked({ data: { email: e.email, revoked: false } }), { success: t("access.restored") }))}>
                                {t("access.restore")}
                              </Button>
                            ) : (
                              <Button type="button" variant="outline" size="sm" className="tap" disabled={busy} onClick={() => setRevoking(e)}>
                                {t("access.revoke")}
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <AlertDialog open={revoking !== null} onOpenChange={(o) => !o && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("access.revoke")}</AlertDialogTitle>
            <AlertDialogDescription>{revoking ? t("access.revokeConfirm", { email: revoking.email }) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-12">{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="h-12"
              onClick={() => {
                const target = revoking;
                setRevoking(null);
                if (target) void run(() => act(() => setRevoked({ data: { email: target.email, revoked: true } }), { success: t("access.revoked") }));
              }}
            >
              {t("access.revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
