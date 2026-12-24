import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/i18n";
import type { MerchantView } from "@/lib/desk/portfolio";

/** The merchant a drill is run on, or a closure is planned for. */
export function MerchantSelect({ merchants, value, onChange, placeholder }: { merchants: MerchantView[]; value: string; onChange: (id: string) => void; placeholder?: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-1.5">
      <Label htmlFor="drill-merchant">{t("drill.merchant")}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="drill-merchant" className="tap bg-card">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {merchants.map((x) => (
            <SelectItem key={x.m.id} value={x.m.id}>
              {x.m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
