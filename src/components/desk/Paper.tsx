import type { ReactNode } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePrintAs } from "@/hooks/use-print-as";
import { useI18n } from "@/i18n";
import { Logo } from "./bits";

export function PaperSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 break-inside-avoid print:mt-3.5">
      <h2 className="border-b pb-1 text-xs font-semibold uppercase tracking-wide">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** One A4 page to read on screen and to save as a PDF, named after `file`. */
export function Paper({ file, title, back, corner, children }: { file: string; title: string; back: ReactNode; corner: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  usePrintAs(file);
  return (
    <>
      <div className="mx-auto mb-4 flex max-w-[190mm] flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button type="button" className="tap gap-2" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          {t("memo.save")}
        </Button>
      </div>
      <p className="mx-auto mb-4 max-w-[190mm] text-xs text-muted-foreground print:hidden">{t("memo.saveHint")}</p>
      <article className="paper mx-auto max-w-[190mm] border bg-card p-5 text-sm text-foreground sm:p-8 print:max-w-none print:border-0 print:p-0 print:text-[10pt]">
        <header className="flex items-start justify-between gap-4 border-b-2 border-foreground pb-3">
          <div className="flex items-center gap-2">
            <Logo />
            <div>
              <p className="text-xs text-muted-foreground">{t("app.company")}</p>
              <h1 className="text-lg font-semibold leading-tight">{title}</h1>
            </div>
          </div>
          <div className="text-right">{corner}</div>
        </header>
        {children}
        <footer className="mt-6 border-t pt-2 text-xs text-muted-foreground print:mt-4 print:text-[8pt]">{t("app.copyright")}</footer>
      </article>
    </>
  );
}
