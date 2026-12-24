import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useI18n, type TKey } from "@/i18n";
import { cn } from "@/lib/utils";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
type Platform = "androidChrome" | "iosSafari" | "iosOther" | "desktop" | "samsung" | "firefox";
const PLATFORMS: Platform[] = ["androidChrome", "iosSafari", "iosOther", "desktop", "samsung", "firefox"];

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

function detect(): Platform {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "iosOther" : "iosSafari";
  if (/SamsungBrowser/.test(ua)) return "samsung";
  if (/Firefox/.test(ua)) return "firefox";
  if (/Android/.test(ua)) return "androidChrome";
  return "desktop";
}
function isInstalled(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** "Download the app": the browser's own install prompt when it offers one, step-by-step help otherwise. Hidden once installed. */
export function InstallButton({ className, variant = "outline" }: { className?: string; variant?: "outline" | "ghost" | "default" }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<Platform>("desktop");
  const [open, setOpen] = useState(false);
  const [, bump] = useState(0);
  useEffect(() => {
    setInstalled(isInstalled());
    setPlatform(detect());
    setReady(true);
    const l = () => {
      setInstalled(isInstalled());
      bump((n) => n + 1);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  if (!ready || installed) return null;

  const onClick = async () => {
    if (deferred) {
      const e = deferred;
      await e.prompt();
      const choice = await e.userChoice;
      if (choice.outcome === "accepted") deferred = null;
      return;
    }
    setOpen(true);
  };
  const steps = (p: Platform) => t(`install.${p}Steps` as TKey).split("|");
  const inFrame = window.self !== window.top;
  return (
    <>
      <Button type="button" variant={variant} onClick={onClick} className={cn("tap h-auto min-h-11 justify-start gap-2 whitespace-normal py-2 text-left", className)}>
        <Download className="size-4" aria-hidden="true" />
        {t("install.button")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>{t("install.title")}</SheetTitle>
            <SheetDescription>{t("install.intro")}</SheetDescription>
          </SheetHeader>
          <div className="mx-auto w-full max-w-2xl space-y-5 px-4">
            {inFrame ? <p className="border border-watch bg-watch-soft px-3 py-2 text-sm">{t("install.previewNote")}</p> : null}
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("install.yourDevice")}</p>
              <h3 className="mt-1 text-sm font-semibold">{t(`install.${platform}` as TKey)}</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                {steps(platform).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("install.otherDevices")}</p>
              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                {PLATFORMS.filter((p) => p !== platform).map((p) => (
                  <div key={p}>
                    <h3 className="text-sm font-semibold">{t(`install.${p}` as TKey)}</h3>
                    <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                      {steps(p).map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
            <Button type="button" className="h-12 w-full" onClick={() => setOpen(false)}>
              {t("common.close")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
