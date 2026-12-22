/**
 * The only place the app's service worker is registered.
 * It never registers in dev, inside an iframe, or on a Lovable preview host, and it removes
 * a worker left behind in those places. Add ?sw=off to any URL to switch it off.
 */
const SW_URL = "/sw.js";
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const LOVABLE_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];

function refuses(): boolean {
  if (!import.meta.env.PROD) return true;
  if (window.self !== window.top) return true;
  const host = window.location.hostname.toLowerCase();
  const label = host.split(".")[0] ?? "";
  if (LOVABLE_SUFFIXES.some((s) => host.endsWith(s)) && (PREVIEW_LABEL.test(label) || /^project--.+-dev$/.test(label))) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

export async function setupServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  let blocked = true;
  try {
    blocked = refuses();
  } catch {
    blocked = true; // a cross-origin frame check can throw; treat it as a preview
  }
  if (blocked) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.filter((r) => (r.active ?? r.waiting ?? r.installing)?.scriptURL.endsWith(SW_URL)).map((r) => r.unregister()));
    return;
  }
  const registration = await navigator.serviceWorker.register(SW_URL);
  try {
    // The worker caches only pages loaded after it took control, so add the current one.
    const cache = await caches.open(`workbox-runtime-${registration.scope}`);
    if (!(await cache.match(window.location.pathname))) await cache.add(window.location.pathname);
  } catch {
    // Offline start for this page is best effort.
  }
}
