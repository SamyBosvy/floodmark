import { useEffect } from "react";

/** True while the person is typing or a dialog is open: single-key shortcuts then stay quiet. */
export function keysBusy(e: KeyboardEvent): boolean {
  const el = e.target instanceof HTMLElement ? e.target : null;
  return e.ctrlKey || e.metaKey || e.altKey || Boolean(el?.closest("input, textarea, select, [contenteditable], [role=combobox], [role=listbox]")) || document.querySelector("[role=dialog]") !== null;
}

/** J opens the next row of a list and K the one before. */
export function useRowKeys(ids: readonly string[], current: string | undefined, open: (id: string) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "j" ? 1 : e.key === "k" ? -1 : 0;
      if (step === 0 || keysBusy(e)) return;
      const at = current ? ids.indexOf(current) : -1;
      const next = ids[at === -1 ? 0 : at + step];
      if (!next) return;
      open(next);
      document.querySelector(`[data-row="${next}"]`)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}
