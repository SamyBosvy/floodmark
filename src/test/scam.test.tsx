import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { scamCasesOf, scamStage, startedLate } from "@/lib/desk/scam-log";
import { merchantYearQuery } from "@/lib/desk/queries";
import { sandbox } from "@/lib/desk/sandbox";
import { DEMO_ACTIONS } from "@/lib/desk/sandbox-actions";
import { demoDesk } from "@/lib/desk/session";
import type { DailyRow, DemoRole } from "@/lib/desk/types";
import type { ScamTrigger } from "@/lib/risk";
import { Route } from "@/routes/_desk.scams";
import { openScreen, portfolio } from "./desk-fixture";

beforeEach(() => {
  sandbox.reset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const NOTE = "Two issuers wrote on the same morning.";
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const answers = { identity: "ok", shop: "concern", delivery: "concern", customers: "ok", money: "ok" } as const;
const latest = () => scamCasesOf(sandbox.get().audit)[0]!;

function setup(role: DemoRole = "risk_analyst") {
  const { qc } = openScreen(Route, "scams", {}, {}, role);
  qc.setQueryData(merchantYearQuery("fjord", portfolio().today).queryKey, []);
  const as = (r: DemoRole) => ({ qc, desk: demoDesk(r) });
  return {
    qc,
    open: (r: DemoRole, over = {}) => DEMO_ACTIONS.openScam(as(r), { merchantId: "fjord", trigger: "provider" as ScamTrigger, metAt: ago(10), note: NOTE, ...over }),
    step: (r: DemoRole, input: object) => DEMO_ACTIONS.stepScam(as(r), { caseId: latest().id, ...input } as Parameters<typeof DEMO_ACTIONS.stepScam>[1]),
    aside: (r: DemoRole, reason: string) => DEMO_ACTIONS.setAsideScam(as(r), { merchantId: "fjord", reason }),
  };
}

describe("a scam alert", () => {
  it("is refused from the wrong people, from the future, too old, or twice", async () => {
    const x = setup();
    expect(await x.open("disputes_specialist")).toMatchObject({ ok: false, error: "forbidden" });
    for (const over of [{ metAt: ago(-1) }, { metAt: ago(24 * 31) }, { note: "Short" }, { trigger: "approval" }]) expect(await x.open("risk_analyst", over)).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.open("risk_analyst")).toMatchObject({ ok: true });
    expect(await x.open("risk_analyst")).toMatchObject({ ok: false });
  });
  it("accepts the newcomers' triggers only in the first six months", async () => {
    const x = setup();
    const since = portfolio().merchants.find((v) => v.m.id === "fjord")!.m.onboarded_on;
    const fresh = Date.parse(since) > Date.now() - 180 * 86_400_000;
    expect((await x.open("risk_analyst", { trigger: "type56" })).ok).toBe(fresh);
  });
  it("goes from the clock to a finding, a second person and the block", async () => {
    const x = setup();
    await x.open("risk_analyst", { metAt: ago(80) });
    expect(await x.step("risk_analyst", { step: "finding", result: "legit", kind: null, answers, reason: NOTE })).toMatchObject({ ok: false });
    await x.step("risk_analyst", { step: "start" });
    expect(startedLate(latest(), ago(0))).toBe(true);
    const finding = { step: "finding", result: "scam", kind: "purchase", answers, reason: NOTE };
    for (const bad of [{ kind: null }, { reason: "Short" }, { answers: { shop: "concern" } }, { answers: { identity: "ok", shop: "ok", delivery: "ok", customers: "ok", money: "ok" } }]) expect(await x.step("risk_analyst", { ...finding, ...bad })).toMatchObject({ ok: false, error: "invalid" });
    expect(await x.step("risk_analyst", finding)).toMatchObject({ ok: true });
    expect(await x.step("risk_analyst", { step: "confirm", reason: NOTE })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await x.step("risk_lead", { step: "return", reason: NOTE })).toMatchObject({ ok: true });
    expect(scamStage(latest())).toBe("looking");
    await x.step("risk_lead", finding);
    expect(await x.step("risk_lead", { step: "confirm", reason: NOTE })).toMatchObject({ ok: false, error: "forbidden" }); // their own finding
  });
  it("blocks only after a confirmed scam", async () => {
    const x = setup();
    await x.open("risk_analyst");
    await x.step("risk_analyst", { step: "start" });
    await x.step("risk_analyst", { step: "finding", result: "scam", kind: "purchase", answers, reason: NOTE });
    expect(await x.step("risk_analyst", { step: "blocked" })).toMatchObject({ ok: false });
    await x.step("risk_lead", { step: "confirm", reason: NOTE });
    expect(scamStage(latest())).toBe("block");
    expect(await x.step("risk_analyst", { step: "blocked" })).toMatchObject({ ok: true });
    expect(scamStage(latest())).toBe("stopped");
  });
  it("reads the approval trigger from the figures, whatever the caller says", async () => {
    const x = setup();
    const row = (d: string, ok: number, failed: number) => ({ merchant_id: "fjord", day: d, channel: "online", payment_count: ok, failed_payments: failed }) as unknown as DailyRow;
    x.qc.setQueryData(merchantYearQuery("fjord", portfolio().today).queryKey, [row("2026-12-15", 50, 0), row("2026-12-21", 5, 95)]);
    vi.useFakeTimers({ now: Date.parse("2026-12-22T09:00:00Z"), toFake: ["Date"] });
    try {
      expect(await x.open("risk_analyst", { trigger: "approval", metAt: "2026-12-22T08:59:00.000Z" })).toMatchObject({ ok: true });
      expect(latest()).toMatchObject({ metAt: "2026-12-22T00:00:00.000Z", due: "2026-12-25T00:00:00.000Z" });
      expect(await x.aside("risk_analyst", NOTE)).toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the page", () => {
  it("records an alert and starts the investigation", async () => {
    const x = setup();
    await x.open("risk_analyst");
    expect(await screen.findByText("The clock is running")).toBeTruthy();
    expect(screen.getAllByText(/^6[12] h \d+ min left$/).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Start the investigation" }));
    expect(await screen.findByText("Started in time")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send for decision" })).toHaveProperty("disabled", true);
  });
});
