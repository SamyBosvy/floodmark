import { diffDays } from "@/lib/format";
import type { MerchantView, Portfolio } from "./portfolio";

/** Ready-made questions about the book. Each one narrows the list on top of the ordinary filters. */
export const VIEWS = ["unreserved", "below_target", "disputes", "review", "new"] as const;
export type View = (typeof VIEWS)[number];
export const UNRESERVED_MIN = 50_000;
export const NEW_DAYS = 90;

export function inView(view: View, v: MerchantView, p: Portfolio, toReview: ReadonlySet<string>): boolean {
  if (view === "unreserved") return v.exposure.reserveHeld <= 0 && v.exposure.ead >= UNRESERVED_MIN;
  if (view === "below_target") return (v.band === "D" || v.band === "E") && v.exposure.reserveHeld < v.exposure.targetReserve;
  if (view === "disputes") return v.monitor.northwind !== "safe";
  if (view === "review") return toReview.has(v.m.id);
  return diffDays(p.today, v.m.onboarded_on) <= NEW_DAYS;
}

export const SORTS = {
  name: (v: MerchantView) => v.m.name,
  band: (v: MerchantView) => v.score?.total ?? 0,
  exposure: (v: MerchantView) => v.exposure.ead,
  reserve: (v: MerchantView) => v.exposure.reserveHeld,
  uncovered: (v: MerchantView) => v.exposure.uncovered,
  loss: (v: MerchantView) => v.exposure.expectedLoss,
  ratio: (v: MerchantView) => v.ratio12,
};
export type SortKey = keyof typeof SORTS;

export function sortMerchants(rows: MerchantView[], key: SortKey, up: boolean): MerchantView[] {
  const get = SORTS[key];
  return [...rows].sort((a, b) => {
    const [x, y] = [get(a), get(b)];
    const order = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return (up ? order : -order) || a.m.name.localeCompare(b.m.name);
  });
}

/** The filters, view and order of the list, as the address bar holds them. */
export interface ListSearch {
  q?: string | undefined;
  band?: string | undefined;
  sector?: string | undefined;
  status?: string | undefined;
  view?: string | undefined;
  sort?: string | undefined;
  up?: boolean | undefined;
}
export interface SavedView {
  name: string;
  search: ListSearch;
}
const KEY = "fm.views";
const MAX = 12;
/** A person's own views stay in their browser: they are a habit, not a record. */
export function readSaved(): SavedView[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is SavedView => typeof x?.name === "string" && typeof x?.search === "object" && x.search !== null).slice(0, MAX) : [];
  } catch {
    return [];
  }
}
/** Adds a view, or replaces the one with the same name. */
export const withSaved = (list: SavedView[], view: SavedView): SavedView[] => [...list.filter((x) => x.name !== view.name), view].slice(-MAX);
export function writeSaved(list: SavedView[]): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
const clean = (s: ListSearch) => JSON.stringify((["q", "band", "sector", "status", "view", "sort", "up"] as const).map((k) => s[k] ?? null));
export const sameSearch = (a: ListSearch, b: ListSearch): boolean => clean(a) === clean(b);
