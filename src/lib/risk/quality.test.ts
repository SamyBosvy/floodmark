import { describe, expect, it } from "vitest";
import { CRITERIA, WEIGHTS, agreement, drawSample, flagsOf, needsNote, scoreOf, summarise, type Flag, type Marks, type QualityCase } from ".";

const all = (over: Partial<Marks> = {}): Marks => ({ decision: "met", evidence: "met", time: "met", record: "met", privacy: "met", ...over });

describe("scoring a case", () => {
  it("weighs the decision most, and the weights make 100", () => {
    expect(CRITERIA.reduce((s, c) => s + WEIGHTS[c], 0)).toBe(100);
    expect(Math.max(...Object.values(WEIGHTS))).toBe(WEIGHTS.decision);
    expect(scoreOf(all())).toEqual({ total: 100, critical: [], passed: true });
    expect(scoreOf(all({ decision: "missed" })).total).toBe(65);
    expect(scoreOf(all({ evidence: "partly" }))).toMatchObject({ total: 88, passed: true });
  });
  it("shares out the weight of what does not apply", () => {
    // 85 points left; half of the evidence's 25 is lost.
    expect(scoreOf(all({ record: "na", evidence: "partly" })).total).toBe(85);
    expect(scoreOf({ decision: "na", evidence: "na", time: "na", record: "na", privacy: "na" })).toEqual({ total: null, critical: [], passed: false });
  });
  it("a missed critical point fails the case", () => {
    expect(scoreOf(all({ time: "missed" }))).toEqual({ total: 0, critical: ["time"], passed: false });
    expect(scoreOf(all({ time: "partly" })).total).toBe(93);
  });
  it("asks for a note below met, and measures agreement", () => {
    expect([needsNote(all()), needsNote(all({ record: "na" })), needsNote(all({ record: "partly" }))]).toEqual([false, false, true]);
    expect(agreement(all(), all({ decision: "partly" }))).toBe(0.8);
  });
});

describe("drawing the sample", () => {
  const base: QualityCase = { ref: "DP-1", reason: "duplicate", amount: 100, payment_date: "2026-11-01", accepted: true, evidence: [{ type: "transaction_records", date: "2026-11-02" }], winRate: 0.6 };
  it("flags what is worth a look", () => {
    expect(flagsOf(base)).toEqual(["gave_up_with_evidence"]);
    expect(flagsOf({ ...base, amount: 20 })).toEqual([]);
    expect(flagsOf({ ...base, accepted: false, evidence: [] })).toEqual(["replied_without_evidence"]);
    expect(flagsOf({ ...base, accepted: false, amount: 500 })).toEqual(["large"]);
  });
  const cases = Array.from({ length: 60 }, (_, i) => ({ ref: `DP-${i}`, flags: (i < 20 ? ["replied_without_evidence"] : i < 23 ? ["large"] : []) as Flag[] }));
  it("is the same every time, differs by month, and mixes flagged with random", () => {
    const refs = (m: string) => drawSample(cases, m).map((c) => c.ref);
    expect(refs("2026-12")).toEqual(refs("2026-12"));
    expect(refs("2026-12")).not.toEqual(refs("2026-11"));
    expect(drawSample([...cases].reverse(), "2026-12").map((c) => c.ref)).toEqual(refs("2026-12"));
    const s = drawSample(cases, "2026-12");
    expect(s).toHaveLength(20);
    expect(s.filter((c) => !c.random)).toHaveLength(10);
    expect(s.filter((c) => c.calibrate)).toHaveLength(5);
    // The rare kind is not crowded out by the common one.
    expect(s.filter((c) => !c.random && c.flags.includes("large"))).toHaveLength(3);
  });
  it("keeps what was already checked, and copes with a small month", () => {
    const out = cases.map((c) => c.ref).find((ref) => !drawSample(cases, "2026-12").some((c) => c.ref === ref))!;
    expect(drawSample(cases, "2026-12", new Set([out])).map((c) => c.ref)).toContain(out);
    expect(drawSample(cases.slice(0, 3), "2026-12")).toHaveLength(3);
    expect(drawSample([], "2026-12")).toEqual([]);
  });
});

it("sums up a month, weakest criterion first", () => {
  const s = summarise([all(), all({ evidence: "missed" }), all({ evidence: "partly", record: "na" }), all({ privacy: "missed" })]);
  expect(s).toMatchObject({ checked: 4, passed: 2, critical: 1, average: (100 + 75 + 85 + 0) / 4 });
  expect(s.lost[0]).toEqual({ criterion: "evidence", judged: 4, share: 0.375 });
  expect(s.lost.find((x) => x.criterion === "record")).toMatchObject({ judged: 3, share: 0 });
});
