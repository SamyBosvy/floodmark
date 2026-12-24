import { expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

import { SAVED_QUERIES } from "@/lib/desk/sql-library";
import { sqlTokens } from "@/lib/desk/sql-tokens";
import { Route as SqlRoute } from "@/routes/_desk.sql";
import { openScreen } from "./desk-fixture";

const ROWS: Record<string, unknown[]> = {
  q_dispute_ratio_by_month: [
    { merchant: "PulseGear", month: "2026-12-01", online_payments: 100, disputes: 5, ratio: 0.05 },
    { merchant: "Old Shop", month: "2026-11-01", online_payments: 100, disputes: 50, ratio: 0.5 },
  ],
  q_maker_equals_checker: [],
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string) => Promise.resolve({ data: ROWS[fn] ?? [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) },
  },
}));

it("colouring never changes the SQL", () => {
  for (const q of SAVED_QUERIES) expect(sqlTokens(q.sql).map((x) => x.text).join("")).toBe(q.sql);
});
it("tells keywords, functions, strings, casts and the workspace parameter apart", () => {
  const kind = (text: string) => sqlTokens("select count(*)::numeric from v where a = :workspace and b = 'won'").find((x) => x.text.trim() === text)?.kind;
  expect(kind("select")).toBe("keyword");
  expect(kind("count")).toBe("function");
  expect(kind(":workspace")).toBe("parameter");
  expect(kind("'won'")).toBe("string");
});
it("shows one query at a time, with the latest month as bars and every row in the table", async () => {
  openScreen(SqlRoute, "sql");
  expect(await screen.findByText("Ratio · December 2026")).toBeInTheDocument();
  expect(screen.getAllByText("PulseGear")).toHaveLength(2);
  expect(screen.getAllByText("Old Shop")).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: /maker equals checker/ }));
  expect(await screen.findByText(/No decision was approved by its own maker/)).toBeInTheDocument();
  expect(screen.queryByText("PulseGear")).toBeNull();
});
