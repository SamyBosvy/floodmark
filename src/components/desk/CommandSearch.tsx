import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useFmt } from "@/hooks/use-fmt";
import { keysBusy } from "@/hooks/use-row-keys";
import { useI18n, type TKey } from "@/i18n";
import { decisionsQuery, disputesQuery, portfolioQuery } from "@/lib/desk/queries";
import { useDesk } from "@/lib/desk/session";
import { useProposalText } from "./parts";

/** G, then a letter. The letters follow the English names, so they stay the same when the language changes. */
export const PAGES = [
  { to: "/exposure", label: "nav.exposure", key: "e" },
  { to: "/merchants", label: "nav.merchants", key: "m" },
  { to: "/disputes", label: "nav.disputes", key: "d" },
  { to: "/decisions", label: "nav.decisions", key: "c" },
  { to: "/drill", label: "nav.drill", key: "r" },
  { to: "/tasks", label: "nav.tasks", key: "k" },
  { to: "/reviews", label: "nav.reviews", key: "v" },
  { to: "/credit", label: "nav.credit", key: "i" },
  { to: "/closures", label: "nav.closures", key: "l" },
  { to: "/monitor", label: "nav.monitor", key: "o" },
  { to: "/deliveries", label: "nav.deliveries", key: "w" },
  { to: "/scams", label: "nav.scams", key: "f" },
  { to: "/attack", label: "nav.attack", key: "b" },
  { to: "/plans", label: "nav.plans", key: "p" },
  { to: "/quality", label: "nav.quality", key: "u" },
  { to: "/score", label: "nav.score", key: "s" },
  { to: "/sql", label: "nav.sql", key: "q" },
  { to: "/audit", label: "nav.audit", key: "a" },
  { to: "/settings", label: "nav.settings", key: "t" },
] as const satisfies ReadonlyArray<{ to: string; label: TKey; key: string }>;

const MAX = 6;
/** "solene" finds "Solène". */
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function CommandSearch() {
  const desk = useDesk();
  const { t, td } = useI18n();
  const f = useFmt();
  const proposal = useProposalText();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const afterG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (keysBusy(e)) return;
      if (e.key === "/" || e.key === "?") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "g") afterG.current = Date.now();
      else if (Date.now() - afterG.current < 1200) {
        afterG.current = 0;
        const page = PAGES.find((p) => p.key === e.key);
        if (page) navigate({ to: page.to });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const ws = desk.workspaceId;
  const { data: p } = useQuery({ ...portfolioQuery(ws), enabled: open });
  const { data: disputes } = useQuery({ ...disputesQuery(ws), enabled: open });
  const { data: decisions } = useQuery({ ...decisionsQuery(ws), enabled: open });
  const q = plain(text.trim());
  const hit = (...parts: string[]) => {
    const all = plain(parts.join(" "));
    return q.split(/\s+/).every((w) => all.includes(w));
  };
  const names = new Map(p?.merchants.map((v) => [v.m.id, v.m.name]));
  const pages = PAGES.filter((x) => !q || hit(t(x.label)));
  const merchants = q ? (p?.merchants ?? []).filter((v) => hit(v.m.name, td(`sector.${v.m.sector}`), td(`country.${v.m.country}`))).sort((a, b) => Number(plain(b.m.name).startsWith(q)) - Number(plain(a.m.name).startsWith(q)) || b.exposure.uncovered - a.exposure.uncovered).slice(0, MAX) : [];
  const active = (s: string) => Number(s === "open" || s === "ready_to_send");
  const foundDisputes = q ? (disputes ?? []).filter((d) => d.type === "dispute" && hit(d.ref, names.get(d.merchant_id) ?? "")).sort((a, b) => active(b.status) - active(a.status)).slice(0, MAX) : [];
  const foundDecisions = q ? (decisions ?? []).filter((d) => hit(d.ref, names.get(d.merchant_id) ?? "", d.maker_name)).slice(0, MAX) : [];

  const go = (run: () => void) => () => {
    setOpen(false);
    setText("");
    run();
  };
  const item = "flex items-center justify-between gap-4 rounded-none px-3 py-2";
  const side = "num shrink-0 text-xs text-muted-foreground";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="tap flex w-12 shrink-0 items-center justify-center gap-2 border bg-background px-3 text-sm text-muted-foreground hover:bg-accent sm:w-full sm:max-w-md sm:shrink sm:justify-start" aria-label={t("find.title")}>
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="hidden min-w-0 flex-1 truncate text-left sm:block">{t("find.placeholder")}</span>
        <kbd className="num hidden border bg-card px-1.5 py-0.5 text-[11px] lg:block">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[12%] max-w-2xl translate-y-0 gap-0 overflow-hidden rounded-none p-0 sm:rounded-none">
          <DialogTitle className="sr-only">{t("find.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("find.placeholder")}</DialogDescription>
          <Command shouldFilter={false} className="rounded-none">
            <CommandInput value={text} onValueChange={setText} placeholder={t("find.placeholder")} className="h-12 text-base" />
            <CommandList className="max-h-[60dvh]">
              <CommandEmpty>{t("find.nothing", { q: text })}</CommandEmpty>
              {merchants.length ? (
                <CommandGroup heading={t("nav.merchants")}>
                  {merchants.map((v) => (
                    <CommandItem key={v.m.id} value={v.m.id} className={item} onSelect={go(() => navigate({ to: "/merchants/$merchantId", params: { merchantId: v.m.id } }))}>
                      <span className="min-w-0 truncate">
                        {v.m.name} <span className="text-xs text-muted-foreground">{td(`sector.${v.m.sector}`)} · {t(`band.${v.band}`)}</span>
                      </span>
                      <span className={side}>{f.eur(v.exposure.uncovered)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {foundDecisions.length ? (
                <CommandGroup heading={t("nav.decisions")}>
                  {foundDecisions.map((d) => (
                    <CommandItem key={d.id} value={d.id} className={item} onSelect={go(() => navigate({ to: "/decisions", search: { id: d.id, tab: "all" } }))}>
                      <span className="min-w-0 truncate">
                        <span className="num">{d.ref}</span> {names.get(d.merchant_id)} <span className="text-xs text-muted-foreground">{proposal(d.proposal)}</span>
                      </span>
                      <span className={side}>{td(`decisionStatus.${d.status}`)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {foundDisputes.length ? (
                <CommandGroup heading={t("nav.disputes")}>
                  {foundDisputes.map((d) => (
                    <CommandItem key={d.id} value={d.id} className={item} onSelect={go(() => navigate({ to: "/disputes", search: active(d.status) ? { d: d.id } : { d: d.id, show: "all" } }))}>
                      <span className="min-w-0 truncate">
                        <span className="num">{d.ref}</span> {names.get(d.merchant_id)} <span className="text-xs text-muted-foreground">{td(`disputeReason.${d.reason}`)} · {td(`disputeStatus.${d.status}`)}</span>
                      </span>
                      <span className={side}>{f.eur(d.amount, 2)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {pages.length ? (
                <CommandGroup heading={t("find.pages")}>
                  {pages.map((x) => (
                    <CommandItem key={x.to} value={x.to} className={item} onSelect={go(() => navigate({ to: x.to }))}>
                      {t(x.label)}
                      <CommandShortcut className="num tracking-normal">G {x.key.toUpperCase()}</CommandShortcut>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
            </CommandList>
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">{t("find.keys")}</p>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
