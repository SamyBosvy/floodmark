import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import { MAX_BULK_LOSSES } from "@/lib/risk";
import { Panel } from "./bits";

export interface Loss {
  id: string;
  ref: string;
  merchant: string;
  detail: string;
  amount: number;
}

/** Several small losses handled with one reason: proposed together by one person, approved together by another. */
export function LossGroup({ kind, losses, onSend }: { kind: "accept" | "approve"; losses: Loss[]; onSend: (ids: string[], reason: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const f = useFmt();
  const shown = losses.slice(0, MAX_BULK_LOSSES);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const picked = shown.filter((l) => !off.has(l.id));
  const total = picked.reduce((s, l) => s + l.amount, 0);
  const toggle = (id: string) =>
    setOff((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const send = async () => {
    setBusy(true);
    if (await onSend(picked.map((l) => l.id), reason)) setReason("");
    setBusy(false);
  };
  return (
    <Panel title={t(`losses.${kind}.title`)} hint={t(`losses.${kind}.hint`)}>
      {losses.length > shown.length ? <p className="border-b px-4 py-2 text-xs text-muted-foreground">{t("losses.first", { n: shown.length, total: losses.length })}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <tbody className="divide-y">
            {shown.map((l) => (
              <tr key={l.id}>
                <td className="w-10 py-1.5 pl-4">
                  <Checkbox checked={!off.has(l.id)} onCheckedChange={() => toggle(l.id)} aria-label={t("losses.pick", { ref: l.ref })} />
                </td>
                <td className="px-3 py-1.5">
                  <span className="font-medium">{l.merchant}</span> <span className="text-xs text-muted-foreground">
                    <span className="num">{l.ref}</span> · {l.detail}
                  </span>
                </td>
                <td className="num py-1.5 pr-4 text-right">{f.eur(l.amount, 2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t bg-muted font-medium">
            <tr>
              <td colSpan={2} className="px-4 py-2">{t("losses.total", { n: picked.length })}</td>
              <td className="num py-2 pr-4 text-right">{f.eur(total, 2)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="space-y-3 border-t px-4 py-4">
        <div className="space-y-1.5">
          <Label htmlFor={`losses-${kind}`}>{t(`losses.${kind}.reason`)}</Label>
          <Textarea id={`losses-${kind}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={2000} />
          <p className="text-xs text-muted-foreground">{t("losses.reasonNote")}</p>
        </div>
        <Button type="button" className="tap" disabled={busy || picked.length === 0 || reason.trim().length < 10} onClick={send}>
          {busy ? t("losses.busy") : t(`losses.${kind}.send`, { n: picked.length })}
        </Button>
      </div>
    </Panel>
  );
}
