import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/desk/AppShell";
import { DeskLoading } from "@/components/desk/bits";
import { supabase } from "@/integrations/supabase/client";
import { syncAccessFn } from "@/lib/desk/desk.functions";
import { DeskProvider, demoDesk, readDemoRole, type Desk } from "@/lib/desk/session";

// The desk itself. It opens either as a demo visitor (a role chosen on /demo, read-only, fictional
// workspace) or as a signed-in person with a role. The session lives in the browser, so this
// layout renders on the client only; every server function checks the caller again.
export const Route = createFileRoute("/_desk")({
  ssr: false,
  beforeLoad: async (): Promise<{ desk: Desk }> => {
    const demoRole = readDemoRole();
    if (demoRole) return { desk: demoDesk(demoRole) };
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const access = await syncAccessFn();
    if (!access.role || !access.workspaceId) throw redirect({ to: "/auth", search: { notice: "norole" } });
    return { desk: { mode: "live", role: access.role, roleLabel: access.role, workspaceId: access.workspaceId, userId: access.userId, name: access.name } };
  },
  pendingComponent: DeskLoading,
  component: DeskLayout,
});

function DeskLayout() {
  const { desk } = Route.useRouteContext();
  return (
    <DeskProvider value={desk}>
      <AppShell>
        <Outlet />
      </AppShell>
    </DeskProvider>
  );
}
