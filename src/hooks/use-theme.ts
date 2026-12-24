import { useCallback, useSyncExternalStore } from "react";

const KEY = "fm.theme";
const CHANGED = "fm:theme";
export type Theme = "light" | "dark";

const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
};
const read = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");

/**
 * Light by default. The choice is stored on the device, and the page itself holds the theme in force:
 * it is set before React starts (THEME_FIRST in __root.tsx), and every switch on screen reads the same value.
 */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => "light" as Theme);
  const setTheme = useCallback((t: Theme) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    try {
      window.localStorage.setItem(KEY, t);
    } catch {
      // The choice still applies for this visit.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { theme, setTheme };
}
