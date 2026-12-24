import { describe, expect, it } from "vitest";
import { DEFAULT_FEES as FEES, ce3Text, ce3Window, checkCe3, checkEvidence, cheapestUnder, costEitherWay, replyAdvice, simulatePrevention, winRateByReason, type Ce3Input, type PreventionCase, type RatioBase } from ".";

const visaFraud = { network: "visa", reason: "fraud", opened_on: "2026-12-10" } as const;
const good = (): Ce3Input => ({
  payments: [
    { paidOn: "2026-03-01", bought: "Portrait course", reportedAsFraud: false },
    { paidOn: "2026-06-15", bought: "Lighting course", reportedAsFraud: false },
  ],
  matches: ["ip", "account"],
  bought: "Editing course",
});

describe("Compelling Evidence 3.0", () => {
  it("counts the window from the dispute: 121 to 365 days before", () => {
    expect(ce3Window("2026-12-10")).toEqual({ from: "2025-12-10", to: "2026-08-11" });
    const at = (day: string) => checkCe3(visaFraud, { ...good(), payments: [good().payments[0], { ...good().payments[1], paidOn: day }] });
    expect(at("2026-08-11")).toEqual([]);
    expect(at("2026-08-12")).toEqual(["too_recent"]);
    expect(at("2025-12-10")).toEqual([]);
    expect(at("2025-12-09")).toEqual(["too_old"]);
  });
  it("needs a device or an IP address, plus one more match", () => {
    const m = (...matches: Ce3Input["matches"]) => checkCe3(visaFraud, { ...good(), matches });
    expect(m("ip", "device")).toEqual([]);
    expect(m("account", "address")).toEqual(["no_device_or_ip"]);
    expect(m("ip")).toEqual(["one_match"]);
    expect(m("ip", "ip")).toEqual(["one_match"]);
  });
  it("refuses a payment reported as fraud, a missing description, the same payment twice, and any other claim", () => {
    const g = good();
    expect(checkCe3(visaFraud, { ...g, payments: [{ ...g.payments[0], reportedAsFraud: true }, g.payments[1]] })).toEqual(["reported"]);
    expect(checkCe3(visaFraud, { ...g, bought: " " })).toEqual(["description"]);
    expect(checkCe3(visaFraud, { ...g, payments: [g.payments[0], g.payments[0]] })).toEqual(["same_payment"]);
    expect(checkCe3({ ...visaFraud, network: "mastercard" }, g)).toEqual(["not_visa_fraud"]);
    expect(checkCe3({ ...visaFraud, reason: "not_received" }, g)).toEqual(["not_visa_fraud"]);
  });
  it("on file, it stands in for the 3-D Secure record and turns the advice to a reply", () => {
    expect(ce3Text(good())).toContain("The same in all three: IP address, customer account.");
    const check = checkEvidence("fraud", [{ type: "purchase_history", date: "2026-12-12" }], "2026-11-20");
    expect(check.canReply).toBe(true);
    expect(checkEvidence("fraud", [{ type: "device_match", date: "2026-12-12" }], "2026-11-20").canReply).toBe(false);
    // At an 18% win rate 60 euros would not be worth it; with the rule met, the whole amount is in play.
    const i = { amount: 60, check, winRate: 0.18, daysLeft: 5 };
    expect(replyAdvice(i)).toMatchObject({ action: "accept_loss" });
    expect(replyAdvice({ ...i, ce3: true })).toMatchObject({ action: "reply", why: "ce3", recovery: 60 });
    expect(replyAdvice({ ...i, amount: 12, ce3: true }).why).toBe("too_small");
    expect(replyAdvice({ ...i, daysLeft: -1, ce3: true }).why).toBe("too_late");
  });
});

// Half of the "not received" cases are won; no other reason has a history.
const rates = winRateByReason([{ reason: "not_received", outcome: "won" }, { reason: "not_received", outcome: "lost" }]);
const c = (id: string, over: Partial<PreventionCase> = {}): PreventionCase => ({ id, network: "visa", reason: "duplicate", amount: 40, ...over });
const base: RatioBase = { visaFraudReports: 2, visaDisputes: 4, visaPayments: 1000, mcChargebacks: 2, mcPaymentsLastMonth: 400 };

describe("refund early or fight", () => {
  it("compares the refund with the cheaper way of letting the dispute come", () => {
    // Never won: 40 + 15 against 40 + 20.
    expect(costEitherWay(c("a"), FEES, rates)).toEqual({ refund: 55, wait: 60, extra: -5 });
    // Mastercard's tool costs more than the fee it avoids.
    expect(costEitherWay(c("a", { network: "mastercard" }), FEES, rates).extra).toBe(9);
    // Worth fighting: 200 x 50% + 20 + 15 = 135 against 215.
    expect(costEitherWay(c("a", { reason: "not_received", amount: 200 }), FEES, rates)).toEqual({ refund: 215, wait: 135, extra: 80 });
  });
  it("takes disputes out of both ratios and leaves the fraud reports in Visa's", () => {
    const cases = [c("1"), c("2", { reason: "fraud" }), c("3", { amount: 500 }), c("4", { reason: "not_received" }), c("5", { network: "mastercard" })];
    const r = simulatePrevention(cases, { upTo: 100, reasons: ["duplicate", "fraud"] }, FEES, rates, base);
    expect(r).toMatchObject({ refunded: 3, amount: 120, extra: -1, visa: { before: 0.006, after: 0.004, removed: 2 }, mastercard: { before: 0.005, after: 0.0025, removed: 1 } });
    expect(r.byReason.map((x) => [x.reason, x.count])).toEqual([["duplicate", 2], ["fraud", 1]]);
  });
  it("finds the cheapest way under a line, or says there is none", () => {
    const cases = [c("dear", { reason: "not_received", amount: 200 }), c("a"), c("b", { amount: 90 }), c("mc", { network: "mastercard" })];
    expect(cheapestUnder(0.007, cases, FEES, rates, base)).toEqual({ kind: "already" });
    // 6 events on 1,000 payments: below 0.5% means 4 at most.
    expect(cheapestUnder(0.005, cases, FEES, rates, base)).toEqual({ kind: "refund", count: 2, extra: -10, largest: 90 });
    expect(cheapestUnder(0.002, cases, FEES, rates, base)).toEqual({ kind: "impossible", floor: 0.003 });
  });
});
