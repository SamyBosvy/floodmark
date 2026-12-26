import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Truck, ShieldAlert, Bot, TrendingDown, DoorClosed, Landmark, Activity, CalendarCheck, ClipboardCheck, Database, Gauge, Info, KeyRound, ListChecks, ListTodo, LogOut, Menu, ScrollText, Settings, Store, TableProperties, Waves } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useFmt } from "@/hooks/use-fmt";
import { useI18n, type TKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { portfolioQuery } from "@/lib/desk/queries";
import { leaveDemo } from "@/lib/desk/leave-demo";
import { permissions, useDesk } from "@/lib/desk/session";
import { cn } from "@/lib/utils";
import { Logo, PageLoading } from "./bits";
import { CommandSearch } from "./CommandSearch";
import { DemoBar } from "./DemoBar";
import { InstallButton } from "./InstallButton";
import { LanguageSwitch, ThemeToggle } from "./Prefs";
import { Tour } from "./Tour";

type NavTo = "/exposure" | "/merchants" | "/disputes" | "/decisions" | "/drill" | "/tasks" | "/reviews" | "/monitor" | "/deliveries" | "/scams" | "/attack" | "/plans" | "/closures" | "/credit" | "/quality" | "/score" | "/sql" | "/audit" | "/settings" | "/about" | "/access";
interface NavItem {
  to: NavTo;
  label: TKey;
  icon: typeof Gauge;
}
const MAIN: NavItem[] = [
  { to: "/exposure", label: "nav.exposure", icon: Gauge },
  { to: "/merchants", label: "nav.merchants", icon: Store },
  { to: "/disputes", label: "nav.disputes", icon: ListChecks },
  { to: "/decisions", label: "nav.decisions", icon: ClipboardCheck },
  { to: "/drill", label: "nav.drill", icon: Waves },
];
const MORE: NavItem[] = [
  { to: "/tasks", label: "nav.tasks", icon: ListTodo },
  { to: "/reviews", label: "nav.reviews", icon: CalendarCheck },
  { to: "/credit", label: "nav.credit", icon: Landmark },
  { to: "/closures", label: "nav.closures", icon: DoorClosed },
  { to: "/monitor", label: "nav.monitor", icon: Activity },
  { to: "/deliveries", label: "nav.deliveries", icon: Truck },
  { to: "/scams", label: "nav.scams", icon: ShieldAlert },
  { to: "/attack", label: "nav.attack", icon: Bot },
  { to: "/plans", label: "nav.plans", icon: TrendingDown },
  { to: "/quality", label: "nav.quality", icon: BadgeCheck },
  { to: "/score", label: "nav.score", icon: TableProperties },
  { to: "/sql", label: "nav.sql", icon: Database },
  { to: "/audit", label: "nav.audit", icon: ScrollText },
  { to: "/settings", label: "nav.settings", icon: Settings },
  { to: "/about", label: "nav.about", icon: Info },
];
const ACCESS: NavItem = { to: "/access", label: "nav.access", icon: KeyRound };

function NavLink({ item, onClick, compact }: { item: NavItem; onClick?: () => void; compact?: boolean }) {
  const { t } = useI18n();
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      {...(onClick ? { onClick } : {})}
      className={cn(
        "tap flex items-center gap-2.5 border-l-2 border-transparent px-3 text-sm text-foreground hover:bg-accent",
        compact && "min-h-14 flex-1 flex-col justify-center gap-0.5 border-l-0 border-t-2 px-1 text-[11px] leading-tight",
      )}
      activeProps={{ className: "border-primary bg-accent font-semibold", "aria-current": "page" }}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className={cn(compact ? "max-w-full truncate" : "truncate")}>{t(item.label)}</span>
    </Link>
  );
}

function Freshness() {
  const desk = useDesk();
  const { t } = useI18n();
  const f = useFmt();
  const { data } = useQuery(portfolioQuery(desk.workspaceId));
  if (!data?.lastLoadedAt) return null;
  // The demo moves its dates forward by whole days, so early in the day the hour of loading can still lie ahead.
  const ahead = Date.parse(data.lastLoadedAt) > Date.now();
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(data.lastLoadedAt));
  return (
    <p className="truncate text-xs text-muted-foreground">
      {t("common.dataAsOf", { when: `${f.rel(data.lastLoadedAt.slice(0, 10), data.today)}${ahead ? "" : ` ${time} UTC`}` })}
    </p>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [moreOpen, setMoreOpen] = useState(false);
  const side = useRef<HTMLElement>(null);
  const path = useLocation({ select: (l) => l.pathname });
  // On a laptop the last items lie below the fold: the open page is always shown in the list.
  useEffect(() => {
    const box = side.current;
    if (!box) return;
    const show = () => {
      const link = box.querySelector<HTMLElement>('[aria-current="page"]');
      if (!link) return;
      const a = box.getBoundingClientRect();
      const b = link.getBoundingClientRect();
      if (b.bottom > a.bottom) box.scrollTop += b.bottom - a.bottom + 8;
      else if (b.top < a.top) box.scrollTop -= a.top - b.top + 8;
    };
    show();
    // The install button below appears a moment later and makes the list shorter.
    if (typeof ResizeObserver === "undefined") return;
    const sized = new ResizeObserver(show);
    sized.observe(box);
    return () => sized.disconnect();
  }, [path]);
  const more = permissions(desk).owner && desk.mode === "live" ? [...MORE, ACCESS] : MORE;

  const leave = async () => {
    await qc.cancelQueries();
    qc.clear();
    if (desk.mode === "demo") {
      leaveDemo();
    }
    else await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
  const leaveLabel = t(desk.mode === "demo" ? "common.exitDemo" : "common.signOut");
  const who = (
    <div className="min-w-0 text-xs">
      {desk.roleLabel === "auditor" ? null : <p className="truncate font-medium">{desk.name}</p>}
      <p className="truncate text-muted-foreground">{t(`roles.${desk.roleLabel}`)}</p>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      {desk.mode === "demo" ? (
        <DemoBar />
      ) : null}
      <div className="flex flex-1">
        <aside className={cn("sticky hidden w-56 shrink-0 flex-col border-r bg-card md:flex print:hidden", desk.mode === "demo" ? "top-7 h-[calc(100dvh-1.75rem)]" : "top-0 h-dvh")}>
          <Link to="/exposure" className="flex items-center gap-2 border-b px-4 py-3">
            <Logo />
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight">{t("app.name")}</span>
              <span className="block truncate text-xs text-muted-foreground">{t("app.company")}</span>
            </span>
          </Link>
          <nav ref={side} aria-label={t("nav.main")} className="flex-1 overflow-y-auto py-2">
            {MAIN.map((i) => (
              <NavLink key={i.to} item={i} />
            ))}
            <p className="mt-4 px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("common.more")}</p>
            {more.map((i) => (
              <NavLink key={i.to} item={i} />
            ))}
          </nav>
          <div className="space-y-2 border-t p-3">
            <InstallButton className="w-full" />
            {who}
            <button type="button" onClick={leave} className="tap flex w-full items-center gap-2 border px-3 text-sm hover:bg-accent">
              <LogOut className="size-4" aria-hidden="true" />
              {leaveLabel}
            </button>
            <p className="text-[11px] leading-tight text-muted-foreground">{t("app.copyright")}</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 border-b bg-card px-4 py-2 print:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <Link to="/exposure" className="flex items-center gap-2 md:hidden" aria-label={t("app.name")}>
                <Logo />
              </Link>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium md:hidden">{t(`roles.${desk.roleLabel}`)}</p>
                <Freshness />
              </div>
            </div>
            <CommandSearch />
            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitch />
              <ThemeToggle className="hidden sm:inline-flex" />
            </div>
          </div>
          <main className="mx-auto w-full max-w-[104rem] flex-1 px-4 pb-24 pt-6 md:px-8 md:pb-10 print:max-w-none print:p-0">
            <Suspense fallback={<PageLoading />}>{children}</Suspense>
          </main>
        </div>
      </div>

      <nav aria-label={t("nav.main")} className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {MAIN.map((i) => (
          <NavLink key={i.to} item={i} compact />
        ))}
        <button type="button" onClick={() => setMoreOpen(true)} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 border-transparent px-1 text-[11px] leading-tight hover:bg-accent">
          <Menu className="size-4" aria-hidden="true" />
          {t("common.more")}
        </button>
      </nav>
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>{t("common.more")}</SheetTitle>
          </SheetHeader>
          <div className="px-2">
            {more.map((i) => (
              <NavLink key={i.to} item={i} onClick={() => setMoreOpen(false)} />
            ))}
            <div className="mt-3 space-y-3 border-t px-2 pt-3">
              <div className="flex items-center justify-between gap-3">
                {who}
                <ThemeToggle />
              </div>
              <InstallButton className="w-full" />
              <button type="button" onClick={leave} className="tap flex w-full items-center gap-2 border px-3 text-sm hover:bg-accent">
                <LogOut className="size-4" aria-hidden="true" />
                {leaveLabel}
              </button>
              <p className="pb-1 text-[11px] leading-tight text-muted-foreground">{t("app.copyright")}</p>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {desk.mode === "demo" ? <Tour /> : null}
    </div>
  );
}

