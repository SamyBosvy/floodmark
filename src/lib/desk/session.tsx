import { createContext, useCallback, useContext } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import type { Block } from "@/lib/risk";
import type { Result } from "./result";
import { DEMO_WORKSPACE_ID, type AppRole, type DemoRole } from "./types";

export interface Desk {
  mode: "demo" | "live";
  role: AppRole;
  /** The label shown for the role; "auditor" is the demo view of the Viewer role. */
  roleLabel: AppRole | "auditor";
  workspaceId: string;
  userId: string | null;
  name: string;
}
const DEMO_KEY = "fm.demoRole";
const DEMO_ROLES: DemoRole[] = ["risk_analyst", "risk_lead", "disputes_specialist", "auditor"];
const DEMO_NAMES: Record<DemoRole, string> = {
  risk_analyst: "Inès Carvalho",
  risk_lead: "Tomasz Wrona",
  disputes_specialist: "Aoife Brennan",
  auditor: "Auditor",
};

export function readDemoRole(): DemoRole | null {
  try {
    const v = window.localStorage.getItem(DEMO_KEY);
    return DEMO_ROLES.includes(v as DemoRole) ? (v as DemoRole) : null;
  } catch {
    return null;
  }
}
export function writeDemoRole(role: DemoRole | null) {
  try {
    if (role) window.localStorage.setItem(DEMO_KEY, role);
    else window.localStorage.removeItem(DEMO_KEY);
  } catch {
    // Without storage the demo cannot be remembered; the visitor picks a role again.
  }
}
export function demoDesk(role: DemoRole): Desk {
  return { mode: "demo", role: role === "auditor" ? "viewer" : role, roleLabel: role, workspaceId: DEMO_WORKSPACE_ID, userId: null, name: DEMO_NAMES[role] };
}

const DeskContext = createContext<Desk | null>(null);
export const DeskProvider = DeskContext.Provider;
export function useDesk(): Desk {
  const d = useContext(DeskContext);
  if (!d) throw new Error("useDesk must be used inside the desk layout");
  return d;
}
export function permissions(d: Desk) {
  return {
    propose: d.role === "owner" || d.role === "risk_analyst" || d.role === "risk_lead",
    review: d.role === "owner" || d.role === "risk_lead",
    disputes: d.role !== "viewer",
    owner: d.role === "owner",
    draft: d.role !== "viewer",
  };
}

export function useBlockText() {
  const { td } = useI18n();
  return useCallback((b: Block) => td(`block.${b.code}`, b.detail), [td]);
}

/**
 * Runs a write. In the demo nothing is sent. An action that passes `demoChecks` (the blocks the shared rules
 * found) shows the visitor the refusal a real user would get; otherwise they are told the demo is read-only.
 * A failure always shows a failure message; success is only reported when the server confirms it.
 */
export function useDeskAction() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const qc = useQueryClient();
  return useCallback(
    async <T,>(run: () => Promise<Result<T>>, opts: { success?: string | ((data: T) => string); onBlocked?: (blocks: Block[]) => void; demoChecks?: Block[] } = {}): Promise<T | null> => {
      if (desk.mode === "demo") {
        const first = opts.demoChecks?.[0];
        if (first) {
          opts.onBlocked?.(opts.demoChecks ?? []);
          toast.error(t("block.title"), { description: `${td(`block.${first.code}`, first.detail)} ${t("block.demoNotLogged")}` });
        } else toast.info(t(opts.demoChecks ? "app.demoChecksPassed" : "app.demoReadOnly"));
        return null;
      }
      let result: Result<T>;
      try {
        result = await run();
      } catch {
        toast.error(t("errors.network"));
        return null;
      }
      if (!result.ok) {
        if (result.error === "blocked" && result.blocks?.length) {
          opts.onBlocked?.(result.blocks);
          const first = result.blocks[0];
          toast.error(t("block.title"), { description: first ? `${td(`block.${first.code}`, first.detail)} ${t("block.logged")}` : t("block.logged") });
        } else if (result.error === "forbidden") toast.error(t("errors.forbidden"));
        else if (result.error === "invalid") toast.error(t("errors.validation"));
        else if (result.error === "duplicate") toast.error(t("access.duplicate"));
        else if (result.error === "uncited") toast.error(t("ai.cannotAccept"));
        else if (result.error === "pending") toast.error(t("settings.alreadyPending"));
        else if (result.error === "locked") toast.error(t("ai.lockedError"));
        else toast.error(t("errors.generic"));
        await qc.invalidateQueries();
        return null;
      }
      await qc.invalidateQueries();
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(result.data) : opts.success);
      return result.data;
    },
    [desk.mode, qc, t, td],
  );
}
