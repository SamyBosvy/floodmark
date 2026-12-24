import { useEffect } from "react";

/**
 * While the page prints, however that was started: light colours, and the reference as the page title,
 * because the browser names the PDF after it.
 */
export function usePrintAs(name: string) {
  useEffect(() => {
    const root = document.documentElement;
    let undo: (() => void) | null = null;
    const before = () => {
      if (undo) return;
      const title = document.title;
      const dark = root.classList.contains("dark");
      document.title = name;
      root.classList.remove("dark");
      undo = () => {
        document.title = title;
        if (dark) root.classList.add("dark");
        undo = null;
      };
    };
    const after = () => undo?.();
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      after();
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [name]);
}
