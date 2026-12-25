import { CLOSURE_STEPS } from "./closure-log";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CE3_DESCRIPTION_MAX, CE3_MATCHES, MAX_BULK_LOSSES, ACCOUNT_BASES, CREDIT_CONDITIONS, CREDIT_OUTCOMES, GROUNDS, MARKS, MEASURES, SCAM_KINDS, SCAM_TRIGGERS, SEATS, STEP_EVENTS } from "@/lib/risk";
import { fail, type Result } from "./result";

const uuid = z.string().uuid();
const role = z.enum(["risk_analyst", "risk_lead", "disputes_specialist", "viewer"]);
const band = z.enum(["A", "B", "C", "D", "E"]);
const proposal = z.union([
  z.object({ type: z.literal("fixed"), amount: z.number().min(0).max(100_000_000) }),
  z.object({ type: z.literal("rolling"), percentage: z.number().min(0).max(1), daysHeld: z.number().int().min(1).max(365) }),
  z.object({ monthlySalesLimit: z.number().min(0).max(1_000_000_000) }),
  z.object({ days: z.number().int().min(1).max(90) }),
  z.object({ action: z.literal("close_account") }),
  z.object({ action: z.enum(["reply", "accept_loss"]), disputeRef: z.string().max(20) }),
  z.object({ band, fromBand: band }),
]);

/** Every handler resolves the caller from their session and refuses when they hold no role. */
async function withActor<T>(ctx: { supabase: import("./types").Db; userId: string }, run: (actor: import("./actor.server").Actor) => Promise<Result<T>>): Promise<Result<T>> {
  const { getActor } = await import("./actor.server");
  const actor = await getActor(ctx);
  if (!actor) return fail("forbidden");
  try {
    return await run(actor);
  } catch (error) {
    console.error("desk action failed", error instanceof Error ? error.message : error);
    return fail("failed");
  }
}

export const prepareSignupFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email: z.string().email().max(254) }).parse(d))
  .handler(async ({ data }) => {
    const { prepareSignup } = await import("./access.server");
    await prepareSignup(data.email);
    return { ok: true as const };
  });

export const syncAccessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { syncAccess } = await import("./access.server");
    return syncAccess(context);
  });

export const inviteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ email: z.string().email().max(254), role }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./access.server")).invite(a, data.email, data.role)));

export const changeRoleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ email: z.string().email().max(254), role }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./access.server")).changeRole(a, data.email, data.role)));

export const setRevokedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ email: z.string().email().max(254), revoked: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./access.server")).setRevoked(a, data.email, data.revoked)));

export const saveDecisionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: uuid.optional(),
        merchantId: uuid,
        kind: z.enum(["reserve", "limit", "payout_delay", "dispute_reply", "close_account", "score_override"]),
        proposal,
        evidenceIds: z.array(z.string().regex(/^EV-\d{4,}$/)).max(40),
        reason: z.string().max(2000),
        disputeId: uuid.optional(),
        aiDraftId: uuid.optional(),
      })
      .refine((x) => {
        const p = x.proposal;
        if (x.kind === "reserve") return "type" in p;
        if (x.kind === "limit") return "monthlySalesLimit" in p;
        if (x.kind === "payout_delay") return "days" in p;
        if (x.kind === "score_override") return "band" in p;
        if (x.kind === "close_account") return "action" in p && p.action === "close_account";
        return "action" in p && (p.action === "reply" || p.action === "accept_loss") && Boolean(x.disputeId);
      }, "Proposal must match the decision kind")
      .parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).saveDecision(context.supabase, a, data)));

export const submitDecisionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).submitDecision(context.supabase, a, data.id)));

export const reviewDecisionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid, action: z.enum(["approve", "return", "reject"]), reason: z.string().max(2000) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).reviewDecision(context.supabase, a, data.id, data.action, data.reason)));

const group = z.object({ ids: z.array(uuid).min(1).max(MAX_BULK_LOSSES), reason: z.string().trim().min(10).max(2000) });
export const acceptLossesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => group.parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).acceptLosses(context.supabase, a, data.ids, data.reason)));

export const sendRaisesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantIds: z.array(uuid).min(1).max(50), locale: z.enum(["en", "fr"]) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).sendRaises(context.supabase, a, data.merchantIds, data.locale)));

export const approveLossesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => group.parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).approveLosses(context.supabase, a, data.ids, data.reason)));

export const recordReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantId: uuid, note: z.string().trim().min(10).max(2000), nextOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).recordReview(context.supabase, a, data)));

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const listPeopleFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => withActor(context, async (a) => ({ ok: true as const, data: await (await import("./tasks.server")).listPeople(a) })));

export const recordStepFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disputeId: uuid, step: z.enum(STEP_EVENTS), note: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).recordStep(context.supabase, a, data)));

const scamReason = z.string().trim().min(20).max(2000);
export const openScamFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantId: uuid, trigger: z.enum(SCAM_TRIGGERS), metAt: z.string().datetime(), note: scamReason }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./scam.server")).openScam(context.supabase, a, data)));
export const setAsideScamFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantId: uuid, reason: scamReason }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./scam.server")).setAsideScam(context.supabase, a, data)));
const checkAnswer = z.enum(["ok", "concern"]);
export const stepScamFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .discriminatedUnion("step", [
        z.object({ caseId: uuid, step: z.literal("start") }),
        z.object({
          caseId: uuid, step: z.literal("finding"), result: z.enum(["scam", "legit"]), kind: z.enum(SCAM_KINDS).nullable(), reason: scamReason,
          answers: z.object({ identity: checkAnswer, shop: checkAnswer, delivery: checkAnswer, customers: checkAnswer, money: checkAnswer }),
        }),
        z.object({ caseId: uuid, step: z.enum(["confirm", "return"]), reason: scamReason }),
        z.object({ caseId: uuid, step: z.literal("blocked") }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./scam.server")).stepScam(context.supabase, a, data)));

export const startPlanFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        merchantId: uuid, length: z.number().int().min(1).max(12), causes: z.array(z.enum(["fraud", "not_received", "not_as_described", "cancelled_subscription", "duplicate"])).min(1).max(5),
        measures: z.array(z.object({ key: z.enum(MEASURES), due: day })).min(1).max(MEASURES.length), lang: z.enum(["en", "fr"]), note: z.string().trim().min(20).max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./remediation.server")).startPlan(context.supabase, a, data)));
export const stepPlanFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.discriminatedUnion("step", [z.object({ planId: uuid, step: z.literal("measure"), measure: z.enum(MEASURES) }), z.object({ planId: uuid, step: z.literal("end"), outcome: z.enum(["solved", "failed"]), reason: z.string().trim().min(20).max(2000) })]).parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./remediation.server")).stepPlan(context.supabase, a, data)));

export const planClosureFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ merchantId: uuid, ground: z.enum(GROUNDS), lastDay: day, lastDelivery: day, match: z.number().int().min(1).max(14).nullable(), lang: z.enum(["en", "fr"]), reason: z.string().trim().min(20).max(2000), compliance: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./closure.server")).planClosure(context.supabase, a, data)));
export const stepClosureFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ closureId: uuid, step: z.enum(CLOSURE_STEPS), reason: z.string().trim().max(2000) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./closure.server")).stepClosure(context.supabase, a, data)));

const money = z.number().finite().min(-1e9).max(1e9);
export const submitCreditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        merchantId: uuid,
        accounts: z.object({ yearEnd: day, basis: z.enum(ACCOUNT_BASES), revenue: money, netProfit: money, cash: money, currentAssets: money, currentLiabilities: money, equity: money }),
        reserve: money,
        conditions: z.array(z.enum(CREDIT_CONDITIONS)).max(CREDIT_CONDITIONS.length),
        reason: z.string().trim().min(20).max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./credit.server")).submitCredit(context.supabase, a, data)));
export const decideCreditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ reviewId: uuid, outcome: z.enum(CREDIT_OUTCOMES), seats: z.array(z.enum(SEATS)).max(SEATS.length), reason: z.string().trim().min(20).max(2000) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./credit.server")).decideCredit(context.supabase, a, data)));

const mark = z.enum(MARKS);
const qualityInput = z.object({ disputeId: uuid, marks: z.object({ decision: mark, evidence: mark, time: mark, record: mark, privacy: mark }), note: z.string().trim().max(2000) });
export const scoreCaseFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => qualityInput.parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./quality.server")).recordQuality(context.supabase, a, "score", data)));
export const agreeCaseFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => qualityInput.parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./quality.server")).recordQuality(context.supabase, a, "agree", data)));

const bought = z.string().trim().min(3).max(CE3_DESCRIPTION_MAX);
const earlier = z.object({ paidOn: day, bought, reportedAsFraud: z.boolean() });
export const addPurchaseHistoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disputeId: uuid, payments: z.tuple([earlier, earlier]), matches: z.array(z.enum(CE3_MATCHES)).max(CE3_MATCHES.length), bought }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).addPurchaseHistory(context.supabase, a, data)));

export const addNoteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantId: uuid, note: z.string().trim().min(3).max(2000) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./tasks.server")).addNote(context.supabase, a, data)));

export const addTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ merchantId: uuid, title: z.string().trim().min(3).max(160), ownerId: uuid, dueOn: day }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./tasks.server")).addTask(context.supabase, a, data)));

export const changeTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ taskId: uuid, ownerId: uuid, dueOn: day }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./tasks.server")).changeTask(context.supabase, a, data)));

export const finishTaskFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ taskId: uuid }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./tasks.server")).finishTask(context.supabase, a, data)));

export const addEvidenceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disputeId: uuid, type: z.string().min(2).max(40).regex(/^[a-z_]+$/), datedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text: z.string().min(3).max(400) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).addEvidence(context.supabase, a, data)));

export const markDisputeSentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disputeId: uuid }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).markDisputeSent(context.supabase, a, data.disputeId)));

export const proposeSettingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ key: z.string().regex(/^[a-z0-9_]+$/).max(60), value: z.number().min(0).max(1_000_000), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).proposeSetting(a, data.key, data.value, data.reason)));

export const reviewSettingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid, approve: z.boolean(), reason: z.string().trim().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./decisions.server")).reviewSetting(a, data.id, data.approve, data.reason)));

export const generateDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ kind: z.enum(["decision_memo", "merchant_notice", "dispute_reply", "score_explanation"]), merchantId: uuid, disputeId: uuid.optional(), proposal: proposal.optional(), locale: z.enum(["en", "fr"]) })
      .parse(d),
  )
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./ai.server")).generateDraft(context.supabase, a, data)));

export const resolveDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid, action: z.enum(["accept", "edit", "reject"]), editedText: z.string().max(6000).optional() }).parse(d))
  .handler(async ({ data, context }) => withActor(context, async (a) => (await import("./ai.server")).resolveDraft(context.supabase, a, data.id, data.action, data.editedText)));

export const logExportFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ format: z.enum(["json", "csv"]) }).parse(d))
  .handler(async ({ data, context }) =>
    withActor(context, async (a) => {
      if (a.role !== "owner") return fail("forbidden");
      const { audit } = await import("./actor.server");
      await audit(a, { action: "export.run", entity: "export", entityId: data.format, after: { format: data.format } });
      return { ok: true as const, data: null };
    }),
  );
