import { useFmt } from "@/hooks/use-fmt";
import { useI18n } from "@/i18n";
import type { ReviewTrigger } from "@/lib/risk";

export function useTriggerText() {
  const { t } = useI18n();
  const f = useFmt();
  return (x: ReviewTrigger): string => {
    if (x.kind === "sales_jump") return t("reviews.trigger.sales_jump", { times: f.num(x.times, 1) });
    if (x.kind === "longer_delivery") return t("reviews.trigger.longer_delivery", { days: f.days(Math.round(x.days)), before: f.days(Math.round(x.before)) });
    return x.before === null ? t("reviews.trigger.refund_new", { rate: f.pct(x.rate, 1) }) : t("reviews.trigger.refund_spike", { rate: f.pct(x.rate, 1), before: f.pct(x.before, 1) });
  };
}
