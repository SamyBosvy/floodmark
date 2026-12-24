import { useSyncExternalStore } from "react";

const KEY = "fm.tour";
let step: number | null | undefined;
const listeners = new Set<() => void>();
const read = (): number | null => {
  if (step === undefined) {
    try {
      const v = window.sessionStorage.getItem(KEY);
      step = v === null ? null : Number(v) || 0;
    } catch {
      step = null;
    }
  }
  return step;
};
/** The step the visitor is on, or null when the tour is closed. Kept for this tab, so a reload does not lose the place. */
export function setTourStep(next: number | null) {
  step = next;
  try {
    if (next === null) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, String(next));
  } catch {
    // Without storage the tour still works until the page is reloaded.
  }
  listeners.forEach((l) => l());
}
export const startTour = () => setTourStep(0);
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useTourStep = () => useSyncExternalStore(subscribe, read, () => null);
