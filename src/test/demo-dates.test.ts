import { describe, expect, it } from "vitest";
import { withDueDay, withSentDates } from "@/lib/desk/load";
import { tasksOf } from "@/lib/desk/task-log";
import type { AuditRow, DisputeRow } from "@/lib/desk/types";

const row = (over: Partial<DisputeRow>) => ({ id: "1", ref: "DP-1", status: "sent", sent_at: null, sent_by_name: null, ...over }) as DisputeRow;
const entry = (over: Partial<AuditRow>) => ({ id: 1, at: "2026-12-30T09:00:00+00:00", actor_name: "Aoife Brennan", action: "task.added", entity: "task", entity_id: "Ask", merchant_id: "m", before: null, after: null, reason: null, ...over }) as AuditRow;

describe("dates that move on with the demo", () => {
  it("takes the sending day from the log only when the row has none", () => {
    const sent = [{ entity_id: "DP-1", at: "2026-12-17T10:00:00+00:00", actor_name: "Aoife Brennan" }];
    expect(withSentDates([row({})], sent)[0]).toMatchObject({ sent_at: "2026-12-17T10:00:00+00:00", sent_by_name: "Aoife Brennan" });
    expect(withSentDates([row({ sent_at: "2026-12-01T10:00:00Z" })], sent)[0]?.sent_at).toBe("2026-12-01T10:00:00Z");
    expect(withSentDates([row({ status: "open" })], sent)[0]?.sent_at).toBeNull();
  });
  it("counts an example task's due day from its entry, across a year end", () => {
    const e = withDueDay(entry({ after: { task: "t", owner_id: "o", owner: "Inès Carvalho", due_in: 5 } }));
    expect(e.after).toEqual({ task: "t", owner_id: "o", owner: "Inès Carvalho", due_on: "2027-01-04" });
    expect(tasksOf([e])[0]?.dueOn).toBe("2027-01-04");
  });
  it("leaves every other entry as it is", () => {
    const e = entry({ after: { task: "t", due_on: "2026-12-31" } });
    expect(withDueDay(e)).toBe(e);
  });
});
