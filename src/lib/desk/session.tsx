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
export const DEMO_ROLES: DemoRole[] = ["risk_analyst", "risk_lead", "disputes_specialist", "auditor"];
export const DEMO_NAMES: Record<DemoRole, string> = {
  risk_analyst: "Inès Carvalho",
  risk_lead: "Tomasz Wrona",
  disputes_specialist: "Aoife Brennan",
  auditor: "Auditor",
};
/** Who a task can be given to in the demo: the people a visitor can play. */
export const DEMO_PEOPLE = DEMO_ROLES.filter((r) => r !== "auditor").map((r) => ({ id: `demo:${r}`, name: DEMO_NAMES[r] }));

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
  return { mode: "demo", role: role === "auditor" ? "viewer" : role, roleLabel: role, workspaceId: DEMO_WORKSPACE_ID, userId: `demo:${role}`, name: DEMO_NAMES[role] };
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

/** Who made something. The demo's roles are people in its history, so a visitor playing one of them owns that person's past work. */
export const makerOf = (d: Desk, row: { maker_id: string; maker_name: string }): string => (d.mode === "demo" && d.userId && row.maker_name === d.name ? d.userId : row.maker_id);

export function useBlockText() {
  const { td } = useI18n();
  return useCallback((b: Block) => td(`block.${b.code}`, b.detail), [td]);
}

/**
 * Runs an action from useDeskFn. A failure always shows a failure message; success is only reported when the action
 * confirms it. In the demo the action has already updated the screens, so nothing is loaded again.
 */
export function useDeskAction() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const qc = useQueryClient();
  return useCallback(
    async <T,>(run: () => Promise<Result<T>>, opts: { success?: string | ((data: T) => string); onBlocked?: (blocks: Block[]) => void } = {}): Promise<T | null> => {
      const reload = () => (desk.mode === "live" ? qc.invalidateQueries() : undefined);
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
        await reload();
        return null;
      }
      await reload();
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(result.data) : opts.success);
      return result.data;
    },
    [desk.mode, qc, t, td],
  );
}
