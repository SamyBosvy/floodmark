import { useRef, useState, type ReactNode } from "react";
import { Image as ImageIcon, Link2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePrintAs } from "@/hooks/use-print-as";
import { useI18n } from "@/i18n";
import { reportImage, type DrillReport } from "@/lib/desk/report-image";
import { downloadBlob } from "@/lib/download";
import { cn } from "@/lib/utils";
import { Logo } from "./bits";
import { DrillPicture } from "./DrillPicture";

/**
 * A drill on the screen, and the same drill on paper. The screen shows `children`; the page only appears when printed,
 * and the image is drawn from it.
 */
export function Shareable({ report, ready, children }: { report: DrillReport; ready: boolean; children: ReactNode }) {
  const { t } = useI18n();
  const paper = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  usePrintAs(report.file);
  const image = async () => {
    if (!paper.current) return;
    setBusy(true);
    try {
      downloadBlob(`${report.file}.png`, await reportImage(report, paper.current));
    } catch {
      toast.error(t("drill.share.failed"));
    }
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(t("common.copied"));
    } catch {
      toast.error(t("common.copyFailed"));
    }
  };
  const max = Math.max(1, ...report.pictures.map((x) => Math.max(x.exposure, x.reserve)));
  return (
    <>
      <div className="print:hidden">
        {children}
        {ready ? (
          <section className="mt-6 flex flex-wrap items-center justify-between gap-3 border bg-card px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">{t("drill.share.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("drill.share.hint")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="tap" disabled={busy} onClick={image}>
                <ImageIcon className="size-4" aria-hidden="true" />
                {t("drill.share.image")}
              </Button>
              <Button type="button" variant="outline" className="tap" onClick={() => window.print()}>
                <Printer className="size-4" aria-hidden="true" />
                {t("drill.share.pdf")}
              </Button>
              <Button type="button" variant="outline" className="tap" onClick={copy}>
                <Link2 className="size-4" aria-hidden="true" />
                {t("drill.share.link")}
              </Button>
            </div>
          </section>
        ) : null}
      </div>
      <div ref={paper} aria-hidden="true" data-paper="" className="paper hidden bg-white text-sm print:block">
        <header className="flex items-start justify-between gap-6 border-b-2 border-foreground pb-3">
          <div>
            <h1 className="text-xl font-semibold">{report.title}</h1>
            {report.lines.map((x) => (
              <p key={x} data-muted="" className="mt-0.5 text-muted-foreground">
                {x}
              </p>
            ))}
          </div>
          <Logo />
        </header>
        <div className={cn("mt-4 grid gap-6", report.pictures.length > 1 && "grid-cols-2")}>
          {report.pictures.map((x, i) => (
            <figure key={i} className="break-inside-avoid">
              {report.pictures.length > 1 ? <figcaption className="mb-1 font-semibold">{x.caption}</figcaption> : null}
              <DrillPicture exposure={x.exposure} level={x.exposure} reserve={x.reserve} max={max} ran />
            </figure>
          ))}
        </div>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t pt-3">
          {report.figures.map((x) => (
            <div key={x.label}>
              <dt className="text-xs text-muted-foreground">{x.label}</dt>
              <dd data-act={x.strong ? "" : undefined} className={cn("num font-medium", x.strong ? "text-2xl text-act" : "text-lg")}>
                {x.value}
              </dd>
            </div>
          ))}
        </dl>
        {report.table ? (
          <table className="mt-4 w-full border-t text-left text-xs">
            <thead>
              <tr className="border-b">
                {report.table.head.map((x, i) => (
                  <th key={x} className={cn("py-1.5 pr-2 font-semibold", i > 0 && "text-right")}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.table.rows.map((r) => (
                <tr key={r[0]} className="break-inside-avoid border-b">
                  {r.map((x, i) => (
                    <td key={i} className={cn("py-1.5 pr-2", i > 0 && "num text-right")}>
                      {x}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {report.list?.length ? (
          <section className="mt-4 break-inside-avoid">
            <h2 className="font-semibold">{report.listTitle}</h2>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              {report.list.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </section>
        ) : null}
        <p className="mt-6 border-t pt-2 text-xs text-muted-foreground">{report.foot}</p>
      </div>
    </>
  );
}

/** "Fjord Getaways" becomes a name every system accepts. */
export const fileName = (...parts: string[]) =>
  parts
    .map((x) => x.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, ""))
    .filter(Boolean)
    .join("_");
