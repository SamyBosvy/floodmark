import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 1024px)";
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
};

/** Whether a list and its detail stand side by side. Matches Tailwind's lg. */
export const useDesktop = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
