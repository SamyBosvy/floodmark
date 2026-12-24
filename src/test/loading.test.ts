import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ started: [] as string[], hang: true }));
vi.mock("@/lib/desk/load", () => {
  const load = (name: string) => () => {
    calls.started.push(name);
    return calls.hang ? new Promise(() => undefined) : Promise.resolve([]);
  };
  return Object.fromEntries(["Audit", "Daily", "Decisions", "Disputes", "Drafts", "Evidence", "Portfolio", "SettingChanges"].map((n) => [`load${n}`, load(n)]));
});
import { decisionsQuery, disputesQuery, portfolioQuery, startLoading } from "@/lib/desk/queries";

afterEach(() => vi.useRealTimers());

it("asks for everything a screen needs at once", async () => {
  startLoading(new QueryClient(), "ws", [portfolioQuery, disputesQuery, decisionsQuery]);
  await vi.waitFor(() => expect(calls.started).toEqual(["Portfolio", "Disputes", "Decisions"]));
});
it("gives up on a request that hangs, and the next try succeeds", async () => {
  vi.useFakeTimers();
  calls.hang = true;
  const result = new QueryClient().fetchQuery({ ...disputesQuery("ws"), retry: 1 });
  await vi.advanceTimersByTimeAsync(9_900);
  calls.hang = false;
  await vi.advanceTimersByTimeAsync(2_000);
  await expect(result).resolves.toEqual([]);
});
