import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { TKey } from "@/i18n";
import { sendRaisesFn, openScamFn, setAsideScamFn, stepScamFn, startPlanFn, stepPlanFn, planClosureFn, stepClosureFn, decideCreditFn, submitCreditFn, agreeCaseFn, scoreCaseFn, acceptLossesFn, addEvidenceFn, addNoteFn, addPurchaseHistoryFn, addTaskFn, approveLossesFn, changeTaskFn, finishTaskFn, generateDraftFn, markDisputeSentFn, proposeSettingFn, recordReviewFn, recordStepFn, resolveDraftFn, reviewDecisionFn, reviewSettingFn, saveDecisionFn, submitDecisionFn } from "./desk.functions";
import type { Result } from "./result";
import { DEMO_ACTIONS } from "./sandbox-actions";
import { useDesk } from "./session";

const LIVE = {
  saveDecision: saveDecisionFn,
  submitDecision: submitDecisionFn,
  reviewDecision: reviewDecisionFn,
  acceptLosses: acceptLossesFn,
  approveLosses: approveLossesFn,
  recordReview: recordReviewFn,
  addNote: addNoteFn,
  addTask: addTaskFn,
  changeTask: changeTaskFn,
  finishTask: finishTaskFn,
  addEvidence: addEvidenceFn,
  addPurchaseHistory: addPurchaseHistoryFn,
  markSent: markDisputeSentFn,
  recordStep: recordStepFn,
  sendRaises: sendRaisesFn,
  openScam: openScamFn,
  setAsideScam: setAsideScamFn,
  stepScam: stepScamFn,
  startPlan: startPlanFn,
  stepPlan: stepPlanFn,
  planClosure: planClosureFn,
  stepClosure: stepClosureFn,
  submitCredit: submitCreditFn,
  decideCredit: decideCreditFn,
  scoreCase: scoreCaseFn,
  agreeCase: agreeCaseFn,
  proposeSetting: proposeSettingFn,
  reviewSetting: reviewSettingFn,
  generateDraft: generateDraftFn,
  resolveDraft: resolveDraftFn,
};
type Name = keyof typeof LIVE;
type Data<K extends Name> = Parameters<(typeof DEMO_ACTIONS)[K]>[1];
type Output<K extends Name> = Awaited<ReturnType<(typeof LIVE)[K]>> | Awaited<ReturnType<(typeof DEMO_ACTIONS)[K]>>;
type Payload<R> = R extends { ok: true; data: infer T } ? T : never;

/**
 * One action of the desk. Signed in, it runs on the server, which checks the caller again. In the demo it runs in this
 * tab's memory by the same rules. The screens cannot tell the difference, so both show the same thing.
 */
export function useDeskFn<K extends Name>(name: K): (arg: { data: Data<K> }) => Promise<Result<Payload<Output<K>>>> {
  const desk = useDesk();
  const qc = useQueryClient();
  const live = useServerFn(LIVE[name] as (arg: { data: unknown }) => Promise<unknown>);
  return useCallback(
    (arg) => {
      const demo = DEMO_ACTIONS[name] as unknown as (c: { qc: typeof qc; desk: typeof desk }, data: unknown) => Promise<unknown>;
      return (desk.mode === "demo" ? demo({ qc, desk }, arg.data) : live(arg)) as Promise<Result<Payload<Output<K>>>>;
    },
    [desk, live, name, qc],
  );
}

/** What to say when a draft was asked for. */
export const draftNotice = (source: "ai" | "template" | "demo"): TKey => (source === "ai" ? "ai.created" : source === "demo" ? "ai.demoTemplate" : "ai.unavailable");
