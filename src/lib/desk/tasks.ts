import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listPeopleFn } from "./desk.functions";
import { auditQuery } from "./queries";
import { DEMO_PEOPLE, useDesk } from "./session";
import { tasksOf, type Person, type Task } from "./task-log";

export * from "./task-log";

/** Every task of the desk. Null until loaded. */
export function useTasks(ws: string): Task[] | null {
  const { data } = useQuery(auditQuery(ws));
  return useMemo(() => (data ? tasksOf(data) : null), [data]);
}

/** The people a task can be given to. */
export function usePeople(): Person[] {
  const desk = useDesk();
  const list = useServerFn(listPeopleFn);
  const { data } = useQuery({
    queryKey: ["people", desk.workspaceId],
    enabled: desk.mode === "live",
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const r = await list();
      if (!r.ok) throw new Error(r.error);
      return r.data;
    },
  });
  return desk.mode === "demo" ? DEMO_PEOPLE : (data ?? []);
}
