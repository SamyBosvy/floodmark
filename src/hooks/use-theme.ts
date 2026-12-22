import { useCallback, useEffect, useState } from "react";

const KEY = "fm.theme";
export type Theme = "light" | "dark";

/** Light by default. The choice is stored on the device. */
export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("light");
  useEffect(() => {
    try {
      if (window.localStorage.getItem(KEY) === "dark") setThemeState("dark");
    } catch {
      // Storage can be blocked; light stays.
    }
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      window.localStorage.setItem(KEY, t);
    } catch {
      // The choice still applies for this visit.
    }
  }, []);
  return { theme, setTheme };
}
