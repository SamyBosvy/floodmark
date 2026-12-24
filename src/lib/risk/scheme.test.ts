import { describe, expect, it } from "vitest";
import { SCHEME_CODES, caseState, needsLead, routeOf, schemeReplyLimit, type CaseEvent, type StepEvent } from ".";

const row = (over: Partial<Parameters<typeof caseState>[0]> = {}): Parameters<typeof caseState>[0] => ({ network: "visa", reason: "not_received", status: "sent", outcome: null, opened_on: "2026-11-01", sent_at: "2026-11-10T09:00:00Z", ...over });
const on = (event: StepEvent, day: string): CaseEvent => ({ event, on: `${day}T08:00:00Z` });

describe("scheme codes and limits", () => {
  it("names each claim the way its scheme does", () => {
    expect(SCHEME_CODES.visa).toEqual({ fraud: "10.4", not_received: "13.1", not_as_described: "13.3", cancelled_subscription: "13.2", duplicate: "12.6" });
    expect([SCHEME_CODES.mastercard.fraud, SCHEME_CODES.mastercard.not_received, SCHEME_CODES.mastercard.duplicate]).toEqual(["4837", "4853", "4834"]);
  });
  it("gives 30 days on Visa and 45 on Mastercard", () => {
    expect(schemeReplyLimit(row())).toBe("2026-12-01");
    expect(schemeReplyLimit(row({ network: "mastercard" }))).toBe("2026-12-16");
    expect(caseState(row({ status: "open", sent_at: null }))).toMatchObject({ turn: "us", limit: "2026-12-01", next: [] });
  });
});

describe("the path of a dispute", () => {
  it("Visa consumer claim: reply, push back, answer, and the issuer files within 10 days", () => {
    expect(caseState(row())).toMatchObject({ turn: "issuer", limit: "2026-12-10", next: ["issuer_gave_in", "issuer_pushed_back"] });
    const back = [on("issuer_pushed_back", "2026-12-01")];
    expect(caseState(row(), back)).toMatchObject({ turn: "us", limit: "2026-12-31", next: ["we_answered", "we_gave_in"] });
    const answered = [...back, on("we_answered", "2026-12-05")];
    expect(caseState(row(), answered)).toMatchObject({ turn: "issuer", limit: "2026-12-15", next: ["issuer_gave_in", "arbitration_filed"] });
    const filed = [...answered, on("arbitration_filed", "2026-12-12")];
    expect(caseState(row(), filed)).toMatchObject({ turn: "scheme", limit: null, next: ["ruled_won", "ruled_lost"] });
    expect(caseState(row(), filed).steps.every((s) => s.state === "done")).toBe(true);
    expect(caseState(row(), [...filed, on("ruled_lost", "2027-01-20")])).toMatchObject({ turn: null, outcome: "lost", next: [] });
  });
  it("Visa fraud: no ordinary reply, and Northwind has 10 days to file", () => {
    const fraud = row({ reason: "fraud" });
    expect(routeOf("visa", "fraud")).toBe("visa_fraud");
    const s = caseState(fraud, [on("issuer_pushed_back", "2026-12-01")]);
    expect(s).toMatchObject({ turn: "us", limit: "2026-12-11", next: ["arbitration_filed", "we_gave_in"] });
    expect(s.steps).toHaveLength(4);
    expect(needsLead("visa_fraud", "arbitration_filed")).toBe(true);
    expect(needsLead("mastercard", "arbitration_filed")).toBe(false);
  });
  it("Mastercard: 30 days to push back, 30 to answer, 15 to file", () => {
    const mc = row({ network: "mastercard" });
    const events = [on("issuer_pushed_back", "2026-12-01"), on("we_answered", "2026-12-05")];
    expect([caseState(mc).limit, caseState(mc, events.slice(0, 1)).limit, caseState(mc, events).limit]).toEqual(["2026-12-10", "2026-12-31", "2026-12-20"]);
  });
  it("ignores a step that cannot follow, and claims no limit without a sending date", () => {
    expect(caseState(row(), [on("ruled_won", "2026-12-01")])).toMatchObject({ outcome: null, turn: "issuer" });
    expect(caseState(row({ sent_at: null }))).toMatchObject({ turn: "issuer", limit: null });
  });
  it("a win is recorded, and a case closed before keeps its result", () => {
    expect(caseState(row(), [on("issuer_gave_in", "2026-12-01")])).toMatchObject({ outcome: "won", turn: null });
    expect(caseState(row({ status: "closed", outcome: "won", sent_at: null }))).toMatchObject({ outcome: "won", turn: null, next: [], limit: null });
    // The row is updated once the case is over; the steps still tell how it got there.
    expect(caseState(row({ status: "closed", outcome: "won" }), [on("issuer_gave_in", "2026-12-01")]).outcome).toBe("won");
  });
});
