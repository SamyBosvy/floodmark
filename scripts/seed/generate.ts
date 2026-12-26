/**
 * Synthetic data for Floodmark. Everything here is fictional.
 * A fixed seed makes every run produce the same rows. Dates are day offsets from an
 * anchor day ("today" at generation time); the database views move them to the real today.
 */
import { createHash } from "node:crypto";
import {
  EVIDENCE_CHECKLIST,
  SETTING_KEYS,
  DEFAULT_THRESHOLDS,
  bandForTotal,
  scorePoints,
  totalPoints,
  type Band,
  type DisputeReason,
  type KycTier,
  type LegalForm,
  type Points,
  type Sector,
} from "../../src/lib/risk";

export const SEED = 20260412;
export const DEMO_WS = "00000000-0000-4000-8000-0000000000d1";
export const LIVE_WS = "00000000-0000-4000-8000-0000000000a2";

// ---------------------------------------------------------------- random numbers
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashInt(s: string): number {
  return createHash("md5").update(s).digest().readUInt32BE(0);
}
type Rng = ReturnType<typeof mulberry32>;
const rngFor = (key: string): Rng => mulberry32(hashInt(`${SEED}:${key}`));
const between = (r: Rng, lo: number, hi: number) => lo + (hi - lo) * r();
const intBetween = (r: Rng, lo: number, hi: number) => Math.floor(between(r, lo, hi + 1));
function pick<T>(r: Rng, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)] as T;
}
function weighted<T extends string>(r: Rng, w: Partial<Record<T, number>>): T {
  const entries = Object.entries(w) as Array<[T, number]>;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  let x = r() * total;
  for (const [k, v] of entries) {
    x -= v;
    if (x <= 0) return k;
  }
  return (entries[0] as [T, number])[0];
}
const round2 = (x: number) => Math.round(x * 100) / 100;

export function uuidFor(key: string): string {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export function isoDate(anchor: string, offset: number): string {
  const d = new Date(`${anchor}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
function isoTime(anchor: string, offset: number, hhmm: string): string {
  return `${isoDate(anchor, offset)}T${hhmm}:00Z`;
}

// ---------------------------------------------------------------- shapes
type Channel = "card_reader" | "online" | "invoice";
interface ChannelSpec {
  perDay: number;
  ticket: number;
  shareLater: number;
  daysToDelivery: number;
}
export interface MerchantSpec {
  key: string;
  name: string;
  legalForm: LegalForm;
  sector: Sector;
  mcc: string;
  country: string;
  tenureDays: number;
  kyc: KycTier;
  health: number;
  status: "active" | "closed" | "failed";
  /** Offset of the last day with data, for closed and failed merchants. */
  endOffset: number;
  negativeBalance: number;
  negativeDays90: number;
  channels: Partial<Record<Channel, ChannelSpec>>;
  refundRate: number;
  growth: number;
  /** Target dispute ratio over 12 months (disputes / online payments). */
  ratio: number;
  /** Share of disputes that fall in the last 90 days. */
  recentShare: number;
  /** Multiplier on sales over the last 14 days. */
  spike14: number;
  story: string | null;
}
export interface DailyRow {
  merchant: number;
  off: number;
  channel: Channel;
  count: number;
  sales: number;
  refunds: number;
  failed: number;
  /** Payments on Visa cards; the rest are Mastercard. Invoices are paid by bank transfer, so zero. */
  visa: number;
  shareLater: number;
  days: number;
}
export interface DisputeRow {
  n: number;
  merchant: number;
  network: "visa" | "mastercard";
  type: "fraud_report" | "dispute";
  reason: DisputeReason;
  amount: number;
  paymentOff: number;
  openedOff: number;
  deadlineOff: number;
  status: "open" | "ready_to_send" | "sent" | "accepted" | "closed";
  outcome: "won" | "lost" | null;
}
export interface EvidenceRow {
  n: number;
  merchant: number;
  dispute: number | null;
  type: string;
  off: number;
  text: string;
}
export interface ScoreRow {
  merchant: number;
  off: number;
  points: Points;
  total: number;
  band: Band;
}
export interface ReserveRow {
  merchant: number;
  type: "rolling" | "fixed";
  percentage: number;
  daysHeld: number;
  balance: number;
  payoutDelayDays?: number;
}
export interface DecisionRow {
  n: number;
  merchant: number;
  kind: string;
  proposal: Record<string, unknown>;
  evidence: number[];
  snapshotOff: number;
  snapshot: Record<string, unknown> | null;
  reason: string | null;
  maker: Person;
  checker: Person | null;
  status: "Draft" | "Submitted" | "Approved" | "Returned" | "Rejected";
  reviewReason: string | null;
  createdOff: number;
  /** Only when it was submitted on a later day than it was drafted. */
  submittedOff?: number;
  decidedOff: number | null;
  draft: number | null;
}
export interface DraftRow {
  n: number;
  merchant: number;
  kind: string;
  text: string;
  cited: number[];
  snapshotOff: number;
  snapshot: Record<string, unknown>;
  status: "pending" | "accepted" | "edited" | "rejected";
  by: Person;
  createdOff: number;
}
export interface AuditRow {
  off: number;
  time: string;
  actor: Person;
  action: string;
  entity: string;
  entityRef: string;
  merchant: number | null;
  before: unknown;
  after: unknown;
  reason: string | null;
}
interface Person {
  key: string;
  name: string;
  role: string;
}
export const PEOPLE = {
  analyst: { key: "ines", name: "Inès Carvalho", role: "risk_analyst" },
  analyst2: { key: "jeroen", name: "Jeroen Smit", role: "risk_analyst" },
  lead: { key: "tomasz", name: "Tomasz Wrona", role: "risk_lead" },
  specialist: { key: "aoife", name: "Aoife Brennan", role: "disputes_specialist" },
  owner: { key: "helene", name: "Hélène Marchetti", role: "owner" },
} satisfies Record<string, Person>;

// ---------------------------------------------------------------- merchant catalogue
const MCC: Record<Sector, string> = {
  restaurants: "5812",
  retail: "5651",
  travel: "4722",
  events: "7922",
  furniture: "5712",
  online_courses: "8299",
  subscriptions: "5968",
  electronics: "5732",
  trades: "1711",
};
const SECTOR_COUNTS: Array<[Sector, number]> = [
  ["restaurants", 25],
  ["retail", 26],
  ["trades", 20],
  ["electronics", 13],
  ["subscriptions", 13],
  ["online_courses", 14],
  ["furniture", 11],
  ["travel", 11],
  ["events", 11],
];
const COUNTRIES = { FR: 34, BE: 14, IE: 14, NL: 20, PL: 22, PT: 16 };
const PLACES: Record<string, string[]> = {
  FR: ["Garonne", "Vercors", "Camargue", "Armor", "Luberon", "Bastide", "Mistral", "Loire", "Cévennes", "Calanque", "Montagne Noire", "Rive Gauche"],
  BE: ["Sablon", "Ardenne", "Meuse", "Schelde", "Kempen", "Zwin", "Hageland", "Condroz"],
  IE: ["Liffey", "Connemara", "Shannon", "Burren", "Claddagh", "Wicklow", "Dingle", "Howth"],
  NL: ["Zeeland", "Veluwe", "Waddenkust", "Amstel", "Biesbosch", "Twente", "Maasstad", "Texel", "Betuwe"],
  PL: ["Wisła", "Mazury", "Tatry", "Bałtyk", "Kaszuby", "Podlasie", "Roztocze", "Wawel", "Odra"],
  PT: ["Alfama", "Douro", "Sado", "Minho", "Arrábida", "Tejo", "Sintra", "Mondego"],
};
const FIRST: Record<string, string[]> = {
  FR: ["Camille", "Julien", "Élodie", "Mathieu", "Solène", "Bastien", "Maëlle", "Antoine"],
  BE: ["Lotte", "Wout", "Margaux", "Brecht", "Noor", "Thibault"],
  IE: ["Niamh", "Cian", "Saoirse", "Declan", "Orla", "Eoin"],
  NL: ["Sanne", "Daan", "Femke", "Ruben", "Lieke", "Bram", "Maud"],
  PL: ["Kasia", "Marek", "Agnieszka", "Piotr", "Zofia", "Tomek", "Ewa"],
  PT: ["Beatriz", "Tiago", "Mariana", "Rui", "Leonor", "Duarte"],
};
const LAST: Record<string, string[]> = {
  FR: ["Moreau", "Lefèvre", "Girard", "Rousseau", "Chevalier", "Perrin", "Marchand", "Barbier"],
  BE: ["Peeters", "Janssens", "Claes", "Wouters", "Dubois", "Maes"],
  IE: ["Byrne", "Doyle", "Kavanagh", "Gallagher", "Nolan", "Hennessy"],
  NL: ["de Vries", "Bakker", "Visser", "Mulder", "van Dijk", "Hendriks", "Kok"],
  PL: ["Nowak", "Wójcik", "Kamiński", "Zieliński", "Lewandowska", "Dąbrowski", "Kozłowska"],
  PT: ["Ferreira", "Sousa", "Oliveira", "Gomes", "Pinto", "Teixeira"],
};
const COMPANY_NOUN: Record<Sector, string[]> = {
  restaurants: ["Bistro", "Kitchen", "Brasserie", "Tavern", "Canteen", "Grill"],
  retail: ["Outfitters", "Goods", "Mercantile", "Boutique", "Supply", "Market"],
  travel: ["Voyages", "Travel", "Escapes", "Tours", "Journeys"],
  events: ["Live", "Events", "Tickets", "Stage", "Nights"],
  furniture: ["Furniture Works", "Joinery", "Interiors", "Workshop"],
  online_courses: ["Academy", "Learning", "Courses", "Campus", "Masterclass"],
  subscriptions: ["Box", "Club", "Monthly", "Crate", "Pantry"],
  electronics: ["Electronics", "Audio", "Devices", "Tech", "Components"],
  trades: ["Plumbing & Heating", "Electrical", "Roofing", "Builders", "Glazing"],
};
const SOLE_NOUN: Record<Sector, string[]> = {
  restaurants: ["Food Truck", "Catering", "Crêperie"],
  retail: ["Ceramics", "Flowers", "Bookshop", "Bikes"],
  travel: ["Guided Walks", "Travel Planning"],
  events: ["Wedding Events", "DJ & Sound"],
  furniture: ["Woodwork", "Upholstery", "Cabinetmaker"],
  online_courses: ["Language Coaching", "Photo Courses", "Yoga Online"],
  subscriptions: ["Coffee Subscription", "Tea Club"],
  electronics: ["Repairs", "Hi-Fi"],
  trades: ["Plumber", "Electrician", "Tiler", "Painter", "Locksmith"],
};
/** Online payments per day are low: these are small firms. */
const ONLINE: Record<Sector, { perDay: [number, number]; ticket: [number, number]; share: [number, number]; days: [number, number] }> = {
  restaurants: { perDay: [1.2, 3], ticket: [28, 46], share: [0, 0.05], days: [0, 1] },
  retail: { perDay: [2, 6], ticket: [45, 95], share: [0.2, 0.4], days: [2, 5] },
  travel: { perDay: [2, 5], ticket: [420, 900], share: [0.55, 0.8], days: [25, 60] },
  events: { perDay: [3, 10], ticket: [45, 130], share: [0.85, 0.97], days: [18, 55] },
  furniture: { perDay: [0.7, 1.6], ticket: [600, 1500], share: [0.7, 0.9], days: [35, 70] },
  online_courses: { perDay: [2, 6], ticket: [90, 280], share: [0.2, 0.45], days: [7, 21] },
  subscriptions: { perDay: [4, 10], ticket: [22, 44], share: [0.15, 0.3], days: [3, 8] },
  electronics: { perDay: [3, 8], ticket: [120, 320], share: [0.4, 0.6], days: [2, 6] },
  trades: { perDay: [0.5, 1.5], ticket: [90, 180], share: [0.1, 0.3], days: [5, 12] },
};
const READER: Partial<Record<Sector, { perDay: [number, number]; ticket: [number, number] }>> = {
  restaurants: { perDay: [22, 70], ticket: [24, 48] },
  retail: { perDay: [10, 35], ticket: [35, 80] },
  electronics: { perDay: [2, 6], ticket: [110, 220] },
  trades: { perDay: [1, 3], ticket: [110, 240] },
  furniture: { perDay: [0.3, 1], ticket: [300, 700] },
};
const INVOICE: Partial<Record<Sector, { perDay: [number, number]; ticket: [number, number] }>> = {
  trades: { perDay: [0.6, 1.8], ticket: [450, 1400] },
  furniture: { perDay: [0.2, 0.6], ticket: [1200, 2600] },
  travel: { perDay: [0.2, 0.6], ticket: [1100, 2400] },
  events: { perDay: [0.1, 0.3], ticket: [900, 2500] },
};
const REFUND_RATE: Record<Sector, [number, number]> = {
  restaurants: [0.002, 0.012],
  retail: [0.02, 0.07],
  travel: [0.02, 0.09],
  events: [0.01, 0.06],
  furniture: [0.01, 0.04],
  online_courses: [0.03, 0.1],
  subscriptions: [0.02, 0.08],
  electronics: [0.03, 0.09],
  trades: [0.003, 0.02],
};
const REASONS: Record<Sector, Partial<Record<DisputeReason, number>>> = {
  restaurants: { duplicate: 40, fraud: 30, not_as_described: 30 },
  retail: { not_received: 35, not_as_described: 30, fraud: 25, duplicate: 10 },
  travel: { not_received: 50, cancelled_subscription: 5, not_as_described: 25, fraud: 20 },
  events: { not_received: 55, not_as_described: 15, fraud: 25, duplicate: 5 },
  furniture: { not_received: 45, not_as_described: 45, duplicate: 10 },
  online_courses: { not_as_described: 45, cancelled_subscription: 30, fraud: 25 },
  subscriptions: { cancelled_subscription: 62, fraud: 18, not_received: 12, duplicate: 8 },
  electronics: { fraud: 45, not_as_described: 28, not_received: 22, duplicate: 5 },
  trades: { not_as_described: 55, duplicate: 30, fraud: 15 },
};
const WIN: Record<DisputeReason, number> = {
  fraud: 0.24,
  not_received: 0.5,
  not_as_described: 0.36,
  cancelled_subscription: 0.3,
  duplicate: 0.72,
};
const EVIDENCE_TEXT: Record<string, string> = {
  authentication_record: "3-D Secure challenge completed by the cardholder's bank before the payment.",
  device_match: "Device and IP address match three earlier undisputed orders from the same account.",
  delivery_record: "Courier scan: delivered and signed for at the address given at checkout.",
  customer_message: "Customer message thread from the merchant's inbox about this order.",
  product_description: "Product page as shown at the time of the order, with photos and dimensions.",
  terms_accepted: "Terms and cancellation policy ticked at sign-up, with timestamp.",
  cancellation_log: "Account log: no cancellation request received before the renewal date.",
  transaction_records: "Two separate orders with different order numbers and basket contents.",
  refund_record: "Refund issued to the original card for the duplicate amount.",
};

function makeCatalogue(): MerchantSpec[] {
  const r = rngFor("catalogue");
  const used = new Set<string>();
  const specs: MerchantSpec[] = [];
  const sectors: Sector[] = [];
  for (const [s, n] of SECTOR_COUNTS) for (let i = 0; i < n; i++) sectors.push(s);
  // Deterministic shuffle.
  for (let i = sectors.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const a = sectors[i] as Sector;
    sectors[i] = sectors[j] as Sector;
    sectors[j] = a;
  }
  sectors.forEach((sector, idx) => {
    const country = weighted(r, COUNTRIES);
    const sole = r() < 0.31;
    let name = "";
    for (let tries = 0; tries < 50 && (!name || used.has(name)); tries++) {
      name = sole
        ? `${pick(r, FIRST[country] ?? [])} ${pick(r, LAST[country] ?? [])} ${pick(r, SOLE_NOUN[sector])}`
        : `${pick(r, PLACES[country] ?? [])} ${pick(r, COMPANY_NOUN[sector])}`;
    }
    used.add(name);
    const failed = idx % 16 === 5; // 9 merchants that later failed
    const closed = idx % 48 === 17; // 3 closed in an orderly way
    const longDelivery = ["travel", "events", "furniture", "online_courses"].includes(sector);
    const distressed = !failed && !closed && longDelivery && idx % 9 === 2; // two or three in band E
    const stressed = !failed && !closed && !distressed && longDelivery && idx % 4 === 1; // band D
    const tenureDays = failed ? intBetween(r, 100, 250) : distressed ? intBetween(r, 62, 85) : stressed ? intBetween(r, 100, 330) : Math.round(between(r, 0.4, 7.5) ** 2 * 32) + 45;
    const o = ONLINE[sector];
    const channels: MerchantSpec["channels"] = {
      online: {
        perDay: between(r, o.perDay[0], o.perDay[1]),
        ticket: between(r, o.ticket[0], o.ticket[1]),
        shareLater: round2(between(r, o.share[0], o.share[1])),
        daysToDelivery: Math.round(between(r, o.days[0], o.days[1])),
      },
    };
    const rd = READER[sector];
    if (rd) channels.card_reader = { perDay: between(r, rd.perDay[0], rd.perDay[1]), ticket: between(r, rd.ticket[0], rd.ticket[1]), shareLater: 0, daysToDelivery: 0 };
    const inv = INVOICE[sector];
    if (inv) channels.invoice = { perDay: between(r, inv.perDay[0], inv.perDay[1]), ticket: between(r, inv.ticket[0], inv.ticket[1]), shareLater: 0, daysToDelivery: 0 };
    const riskyKyc = distressed || stressed ? true : failed ? idx % 32 !== 5 : r() < 0.14;
    const rr = REFUND_RATE[sector];
    specs.push({
      key: `m${idx}`,
      name,
      legalForm: sole ? "sole_trader" : "company",
      sector,
      mcc: MCC[sector],
      country,
      tenureDays,
      kyc: riskyKyc ? "High" : r() < 0.4 ? "Medium" : "Low",
      health: intBetween(r, failed ? 18 : 35, failed ? 60 : 96),
      status: failed ? "failed" : closed ? "closed" : "active",
      endOffset: failed ? -intBetween(r, 40, 140) : closed ? -intBetween(r, 30, 200) : -1,
      negativeBalance: distressed ? Math.round(between(r, 1400, 4200)) : !failed && r() < 0.07 ? Math.round(between(r, 150, 2600)) : 0,
      negativeDays90: failed ? intBetween(r, 11, 16) : distressed ? intBetween(r, 11, 15) : stressed ? intBetween(r, 6, 10) : r() < 0.18 ? intBetween(r, 1, 7) : 0,
      channels,
      refundRate: failed || distressed ? between(r, 0.09, 0.15) : between(r, rr[0], rr[1]) * (stressed ? 1.6 : 1),
      growth: between(r, -0.1, 0.35),
      ratio: between(r, 0.001, 0.0026) + (r() < 0.2 ? between(r, 0, 0.002) : 0),
      recentShare: 0.25,
      spike14: distressed ? 2.4 : stressed ? 1.7 : failed ? 2.3 : 1,
      story: null,
    });
  });

  // Ten merchants above Northwind's watch line: eight between 0.65% and 1.4%, two above 1.5%.
  const candidates = specs
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.status === "active" && s.tenureDays > 400 && ["retail", "online_courses", "subscriptions", "electronics", "events", "travel"].includes(s.sector));
  const elevated = [0.0068, 0.0079, 0.0088, 0.0097, 0.0108, 0.0121, 0.0134, 0.0171];
  elevated.forEach((ratio, k) => {
    const c = candidates[k * 3];
    if (!c) throw new Error("not enough candidates for elevated ratios");
    c.s.ratio = ratio;
    c.s.recentShare = 0.55;
    if (c.s.channels.online) c.s.channels.online.perDay = between(r, 6.5, 9.5);
  });

  const base = (o: Partial<MerchantSpec> & Pick<MerchantSpec, "key" | "name" | "sector" | "country" | "channels">): MerchantSpec => ({
    legalForm: "company",
    mcc: MCC[o.sector],
    tenureDays: 400,
    kyc: "Medium",
    health: 60,
    status: "active",
    endOffset: -1,
    negativeBalance: 0,
    negativeDays90: 0,
    refundRate: 0.02,
    growth: 0.05,
    ratio: 0.002,
    recentShare: 0.25,
    spike14: 1,
    story: o.key,
    ...o,
  });
  const stories: MerchantSpec[] = [
    base({
      key: "fjord", name: "Fjord Getaways", sector: "travel", country: "IE", tenureDays: 62, kyc: "High", health: 86,
      negativeDays90: 6, refundRate: 0, ratio: 0, growth: 0,
      channels: { online: { perDay: 5, ticket: 800, shareLater: 0.6, daysToDelivery: 45 } },
    }),
    base({
      key: "lumen", name: "Lumen Festival Tickets", sector: "events", country: "BE", tenureDays: 310, kyc: "High", health: 74,
      refundRate: 0.012, ratio: 0.0031, negativeDays90: 6,
      channels: { online: { perDay: 9, ticket: 95, shareLater: 0.97, daysToDelivery: 24 } },
    }),
    base({
      key: "brisson", name: "Atelier Brisson", sector: "furniture", country: "FR", legalForm: "sole_trader", tenureDays: 1240, kyc: "Low", health: 78,
      refundRate: 0.008, ratio: 0.0018,
      channels: { online: { perDay: 0.9, ticket: 1150, shareLater: 0.92, daysToDelivery: 75 }, invoice: { perDay: 0.3, ticket: 2400, shareLater: 0, daysToDelivery: 0 } },
    }),
    base({
      key: "pulsegear", name: "PulseGear", sector: "electronics", country: "NL", tenureDays: 690, kyc: "Medium", health: 64,
      refundRate: 0.045, ratio: 0.0185, recentShare: 0.9,
      channels: { online: { perDay: 7, ticket: 260, shareLater: 0.5, daysToDelivery: 4 }, card_reader: { perDay: 2, ticket: 180, shareLater: 0, daysToDelivery: 0 } },
    }),
    base({
      key: "kinoa", name: "Kinoa Box", sector: "subscriptions", country: "FR", tenureDays: 860, kyc: "High", health: 58,
      refundRate: 0.045, ratio: 0.0126, recentShare: 0.6,
      channels: { online: { perDay: 10, ticket: 35, shareLater: 0.25, daysToDelivery: 6 } },
    }),
    base({
      key: "mirabelle", name: "Café Mirabelle", sector: "restaurants", country: "FR", tenureDays: 2150, kyc: "Low", health: 91,
      refundRate: 0.003, ratio: 0, growth: 0.04,
      channels: { card_reader: { perDay: 62, ticket: 31, shareLater: 0, daysToDelivery: 0 }, online: { perDay: 3, ticket: 48, shareLater: 0, daysToDelivery: 0 } },
    }),
  ];
  return [...stories, ...specs];
}

// ---------------------------------------------------------------- daily totals
const WEEKDAY: Record<Channel, Partial<Record<Sector, number[]>> & { default: number[] }> = {
  // Monday first.
  card_reader: { default: [0.85, 0.9, 0.95, 1, 1.25, 1.4, 0.65], restaurants: [0.7, 0.8, 0.9, 1, 1.35, 1.5, 0.75] },
  online: { default: [1.05, 1, 1, 1, 0.95, 0.95, 1.05] },
  invoice: { default: [1.3, 1.4, 1.4, 1.3, 1.1, 0.25, 0.25] },
};
const SEASON_PEAK: Record<Sector, number> = {
  restaurants: 200, retail: 345, travel: 30, events: 170, furniture: 280, online_courses: 265, subscriptions: 340, electronics: 335, trades: 120,
};
function seasonal(sector: Sector, iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  const doy = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
  return 1 + 0.18 * Math.cos((2 * Math.PI * (doy - SEASON_PEAK[sector])) / 365);
}
function weekday(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The share of disputes on Visa cards is 58% (see makeDisputes), so payments are split the same way. */
export function visaPayments(day: string, channel: string, count: number): number {
  if (channel === "invoice") return 0;
  const n = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.UTC(2000, 0, 1)) / 86400000);
  // Spreads the rounding evenly, so small merchants are not all rounded the same way.
  return Math.min(count, Math.floor((count * 58 + ((n * 37 + count * 17 + (channel === "online" ? 50 : 0)) % 100)) / 100));
}

function makeDaily(specs: MerchantSpec[], anchor: string): DailyRow[] {
  const rows: DailyRow[] = [];
  specs.forEach((m, mi) => {
    const r = rngFor(`daily:${m.key}`);
    const start = Math.max(-365, -m.tenureDays);
    for (let off = start; off <= m.endOffset; off++) {
      const iso = isoDate(anchor, off);
      for (const channel of ["card_reader", "online", "invoice"] as Channel[]) {
        const c = m.channels[channel];
        if (!c) continue;
        let count: number;
        let sales: number;
        let failed: number;
        let refunds: number;
        const shareLater = c.shareLater;
        let days = c.daysToDelivery;
        const age = -off - 1; // 0 = yesterday
        if (m.key === "fjord") {
          // Exact figures: 30-day average 4,000 now; 3,200 as seen 11 days ago.
          sales = age <= 9 ? 5380 : age === 10 ? 5400 : age <= 43 ? 3200 : 2400;
          count = Math.round(sales / c.ticket);
          refunds = 0;
          failed = age % 5 === 0 ? 1 : 0;
        } else {
          const wd = (WEEKDAY[channel][m.sector] ?? WEEKDAY[channel].default)[weekday(iso)] ?? 1;
          const trend = 1 + m.growth * (1 + off / 365);
          let lambda = c.perDay * wd * seasonal(m.sector, iso) * trend * between(r, 0.8, 1.2) * (off - m.endOffset > -14 ? m.spike14 : 1);
          if (m.key === "lumen" && channel === "online") {
            // Sales climb towards the festival date, 24 days from today.
            lambda = c.perDay * (age > 120 ? 0.25 : age > 60 ? 1 : age > 20 ? 4 : 10) * between(r, 0.85, 1.15);
            days = 24 + age + 1;
          }
          count = Math.floor(lambda + r());
          sales = round2(count * c.ticket * between(r, 0.82, 1.22));
          refunds = count > 0 && r() < 0.5 ? round2(sales * m.refundRate * 2 * between(r, 0.5, 1.5)) : 0;
          failed = channel === "invoice" ? 0 : Math.floor(count * between(r, 0.02, 0.07) + r());
          if (m.key === "pulsegear" && channel === "online") {
            // Card-testing attack: a burst of small failed payments over the last two days.
            if (age === 0) failed = 412;
            else if (age === 1) failed = 96;
            else failed = Math.min(failed, 4);
          }
        }
        if (count === 0 && failed === 0) continue;
        rows.push({ merchant: mi, off, channel, count, visa: visaPayments(iso, channel, count), sales, refunds, failed, shareLater, days });
      }
    }
  });
  return rows;
}

// ---------------------------------------------------------------- disputes and evidence
function makeDisputes(specs: MerchantSpec[], daily: DailyRow[]): DisputeRow[] {
  const onlineByMerchant = new Map<number, DailyRow[]>();
  for (const d of daily) {
    if (d.channel !== "online") continue;
    const list = onlineByMerchant.get(d.merchant) ?? [];
    list.push(d);
    onlineByMerchant.set(d.merchant, list);
  }
  const out: Omit<DisputeRow, "n">[] = [];
  specs.forEach((m, mi) => {
    const r = rngFor(`disputes:${m.key}`);
    const days = onlineByMerchant.get(mi) ?? [];
    const payments = days.reduce((s, d) => s + d.count, 0);
    if (m.ratio <= 0 || payments === 0) return;
    let n = Math.round(m.ratio * payments);
    if (n === 0 && payments >= 180) n = 1;
    const first = Math.max(-365, -m.tenureDays) + 15;
    const ticket = m.channels.online?.ticket ?? 60;
    for (let k = 0; k < n; k++) {
      let opened: number;
      if (m.key === "kinoa") {
        // Rising: each later dispute lands closer to today.
        opened = -Math.max(1, Math.round(330 * (1 - Math.sqrt((k + 0.5) / n))));
      } else if (m.key === "brisson") {
        opened = -212;
      } else if (m.key === "pulsegear" && k < Math.round(n * 0.7)) {
        opened = -intBetween(r, 1, 9);
      } else if (m.status === "active" && r() < m.recentShare) {
        opened = -intBetween(r, 1, 90);
      } else {
        opened = intBetween(r, first, Math.min(m.endOffset, -1));
      }
      opened = Math.max(first, Math.min(opened, m.endOffset));
      let reason = weighted<DisputeReason>(r, REASONS[m.sector]);
      if (m.key === "kinoa" && r() < 0.85) reason = "cancelled_subscription";
      if (m.key === "pulsegear" && opened >= -9) reason = "fraud";
      const network: DisputeRow["network"] = r() < 0.58 ? "visa" : "mastercard";
      const type: DisputeRow["type"] = reason === "fraud" && (network === "visa" ? r() < 0.75 : r() < 0.2) ? "fraud_report" : "dispute";
      const deadline = opened + (network === "visa" ? 20 : 30);
      let status: DisputeRow["status"];
      let outcome: DisputeRow["outcome"] = null;
      if (type === "fraud_report") {
        status = "closed"; // a fraud report is a notice; there is nothing to reply to
      } else if (deadline >= 1) {
        status = r() < 0.12 ? "sent" : "open";
      } else {
        const won = r() < WIN[reason];
        outcome = won ? "won" : "lost";
        status = !won && r() < 0.3 ? "accepted" : "closed";
      }
      const amount = m.key === "pulsegear" && opened >= -9 ? round2(between(r, 4, 39)) : round2(ticket * between(r, 0.6, 1.5));
      out.push({ merchant: mi, network, type, reason, amount, paymentOff: opened - intBetween(r, 6, 40), openedOff: opened, deadlineOff: deadline, status, outcome });
    }
  });
  out.sort((a, b) => a.openedOff - b.openedOff || a.merchant - b.merchant);
  return out.map((d, i) => ({ ...d, n: i + 1 }));
}

function makeEvidence(specs: MerchantSpec[], disputes: DisputeRow[]): EvidenceRow[] {
  const out: EvidenceRow[] = [];
  const r = rngFor("evidence");
  let n = 0;
  for (const d of disputes) {
    if (d.type === "fraud_report") continue;
    const list = EVIDENCE_CHECKLIST[d.reason];
    // Won disputes had everything; lost ones often did not; open ones are a mix the desk must sort out.
    const mode = d.outcome === "won" ? "full" : d.outcome === "lost" ? (r() < 0.55 ? "partial" : "none") : pick(r, ["full", "full", "full", "partial", "partial", "none", "misdated"] as const);
    list.forEach((item, idx) => {
      if (mode === "none") return;
      if (mode === "partial" && item.required && idx === list.findIndex((i) => i.required)) return;
      if (!item.required && r() < 0.5) return;
      let off = Math.min(d.openedOff - 1, d.paymentOff + intBetween(r, 1, 5));
      if (item.type === "terms_accepted" || item.type === "product_description" || item.type === "authentication_record") off = d.paymentOff;
      if (mode === "misdated" && item.afterPayment) off = d.paymentOff - intBetween(r, 2, 6);
      n += 1;
      out.push({ n, merchant: d.merchant, dispute: d.n, type: item.type, off, text: EVIDENCE_TEXT[item.type] ?? item.type });
    });
  }
  return out;
}

// ---------------------------------------------------------------- metrics (mirrors the merchant_metrics database function)
export interface SeedMetrics {
  onlineSales30: number;
  shareLater: number;
  daysToDelivery: number;
  cardSales90: number;
  sales30: number;
  refunds30: number;
  sales14: number;
  salesPrior30: number;
  onlineCount30: number;
  onlineCountPrior60: number;
  onlineCount12m: number;
  disputes30: number;
  disputesPrior60: number;
  disputes12m: number;
  /** Disputes only: a fraud report is a notice, not a chargeback. */
  disputeValue90: number;
  reportedValue90: number;
  won: number;
  lost: number;
}
export function metricsAt(mi: number, daily: DailyRow[], disputes: DisputeRow[], asOf = 0): SeedMetrics {
  const m: SeedMetrics = {
    onlineSales30: 0, shareLater: 0, daysToDelivery: 0, cardSales90: 0, sales30: 0, refunds30: 0, sales14: 0, salesPrior30: 0,
    onlineCount30: 0, onlineCountPrior60: 0, onlineCount12m: 0, disputes30: 0, disputesPrior60: 0, disputes12m: 0, disputeValue90: 0, reportedValue90: 0, won: 0, lost: 0,
  };
  let wShare = 0;
  let wDays = 0;
  for (const d of daily) {
    if (d.merchant !== mi || d.off >= asOf || d.off < asOf - 366) continue;
    const age = asOf - d.off; // 1 = the day before
    if (d.channel === "online") {
      m.onlineCount12m += d.count;
      if (age <= 30) {
        m.onlineSales30 += d.sales;
        m.onlineCount30 += d.count;
        wShare += d.sales * d.shareLater;
        wDays += d.sales * d.shareLater * d.days;
      } else if (age <= 90) m.onlineCountPrior60 += d.count;
    }
    if (d.channel !== "invoice" && age <= 90) m.cardSales90 += d.sales;
    if (age <= 30) {
      m.sales30 += d.sales;
      m.refunds30 += d.refunds;
    }
    if (age <= 14) m.sales14 += d.sales;
    else if (age <= 44) m.salesPrior30 += d.sales;
  }
  m.shareLater = m.onlineSales30 > 0 ? wShare / m.onlineSales30 : 0;
  m.daysToDelivery = wShare > 0 ? wDays / wShare : 0;
  for (const d of disputes) {
    if (d.merchant !== mi || d.openedOff > asOf) continue;
    const age = asOf - d.openedOff;
    if (age <= 365) {
      m.disputes12m += 1;
      if (d.outcome === "won") m.won += 1;
      if (d.outcome === "lost") m.lost += 1;
    }
    if (age <= 30) m.disputes30 += 1;
    else if (age <= 90) m.disputesPrior60 += 1;
    if (age <= 90) m.reportedValue90 += d.amount;
    if (age <= 90 && d.type === "dispute") m.disputeValue90 += d.amount;
  }
  return m;
}
function scoreFor(spec: MerchantSpec, m: SeedMetrics, asOf: number): Points {
  return scorePoints({
    monthsAsCustomer: Math.max(0, (spec.tenureDays + asOf) / 30.44),
    sector: spec.sector,
    disputeRatio30: m.onlineCount30 > 0 ? m.disputes30 / m.onlineCount30 : 0,
    disputeRatioPrior60: m.onlineCountPrior60 > 0 ? m.disputesPrior60 / m.onlineCountPrior60 : 0,
    refundRate30: m.sales30 > 0 ? m.refunds30 / m.sales30 : 0,
    salesSpikeRatio: m.salesPrior30 > 0 ? m.sales14 / 14 / (m.salesPrior30 / 30) : 1,
    negativeBalanceDays90: spec.negativeDays90,
    avgDaysToDelivery: m.daysToDelivery,
    kycTier: spec.kyc,
  });
}

// ---------------------------------------------------------------- the whole data set
export interface SeedData {
  anchor: string;
  merchants: MerchantSpec[];
  daily: DailyRow[];
  disputes: DisputeRow[];
  evidence: EvidenceRow[];
  scores: ScoreRow[];
  reserves: ReserveRow[];
  decisions: DecisionRow[];
  drafts: DraftRow[];
  audit: AuditRow[];
  settings: Array<{ key: string; value: number; unit: string; kind: string; source: string; checkedOff: number; checkedOn: string | null }>;
  settingChanges: Array<{ key: string; oldValue: number; newValue: number; reason: string; maker: Person; createdOff: number }>;
}

/** Read on SOURCES_CHECKED. A source ends with the address of the page, which the Settings screen turns into a link. */
const VAMP = "https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf";
const ECP = "https://www.jpmorgan.com/directdoc/mastercard-excessive-chargeback-program-guide.pdf";
export const SOURCES_CHECKED = "2026-12-24";
const SETTING_META: Record<string, { unit: string; kind: "scheme_rule" | "northwind_assumption"; source: string }> = {
  visa_merchant_ratio: { unit: "pct", kind: "scheme_rule", source: `Visa Acquirer Monitoring Program fact sheet: "excessive" merchants in the EU from 1 April 2026. ${VAMP}` },
  visa_min_events: { unit: "num", kind: "scheme_rule", source: `Visa Acquirer Monitoring Program fact sheet: minimum fraud reports and disputes in a month, for merchants and for acquirers. ${VAMP}` },
  visa_portfolio_line_1: { unit: "pct", kind: "scheme_rule", source: `Visa Acquirer Monitoring Program fact sheet: acquirer portfolio "above standard". ${VAMP}` },
  visa_portfolio_line_2: { unit: "pct", kind: "scheme_rule", source: `Visa Acquirer Monitoring Program fact sheet: acquirer portfolio "excessive". ${VAMP}` },
  mc_ratio: { unit: "pct", kind: "scheme_rule", source: `Mastercard Excessive Chargeback Program, first tier, as published by J.P. Morgan for its merchants. ${ECP}` },
  mc_min_chargebacks: { unit: "num", kind: "scheme_rule", source: `Mastercard Excessive Chargeback Program, first tier, as published by J.P. Morgan for its merchants. ${ECP}` },
};
function makeSettings() {
  const keys = Object.keys(SETTING_KEYS);
  const flat: Record<string, number> = {};
  const t = DEFAULT_THRESHOLDS;
  Object.assign(flat, {
    coverage_a: t.coverage.A, coverage_b: t.coverage.B, coverage_c: t.coverage.C, coverage_d: t.coverage.D, coverage_e: t.coverage.E,
    pd_a: t.pd.A, pd_b: t.pd.B, pd_c: t.pd.C, pd_d: t.pd.D, pd_e: t.pd.E,
    lgd_floor: t.lgdFloor, snapshot_max_age_days: t.snapshotMaxAgeDays,
    visa_merchant_ratio: t.visaMerchantRatio, visa_min_events: t.visaMinEvents, visa_portfolio_line_1: t.visaPortfolioLine1, visa_portfolio_line_2: t.visaPortfolioLine2,
    mc_ratio: t.mcRatio, mc_min_chargebacks: t.mcMinChargebacks, nw_watch: t.nwWatch, nw_act: t.nwAct, nw_min_events: t.nwMinEvents,
    card_testing_multiple: t.cardTestingMultiple, card_testing_min_failed: t.cardTestingMinFailed, dispute_due_red_days: t.disputeDueRedDays,
    health_high: t.healthHigh, drill_delivery_stop_days: t.drillDeliveryStopDays, drill_card_testing_share: t.drillCardTestingShare, drill_holiday_multiplier: t.drillHolidayMultiplier,
  });
  return keys.map((key) => {
    const meta = SETTING_META[key];
    const unit = meta?.unit ?? (key.startsWith("coverage") || key.startsWith("pd_") || key === "lgd_floor" || key === "nw_watch" || key === "nw_act" || key === "drill_card_testing_share" ? "pct" : key.includes("days") ? "days" : key.includes("multiple") || key.includes("multiplier") ? "x" : "num");
    return {
      key,
      value: flat[key] ?? 0,
      unit,
      kind: meta?.kind ?? "northwind_assumption",
      source: meta?.source ?? "Northwind Payments risk policy (fictional)",
      checkedOff: -47,
      checkedOn: meta ? SOURCES_CHECKED : null,
    };
  });
}

/** Past decisions with a refused attempt in their trail. */
const STALE_ATTEMPT = 7;
const SELF_APPROVAL = 11;

export function generate(anchor: string): SeedData {
  const merchants = makeCatalogue();
  const daily = makeDaily(merchants, anchor);
  const disputes = makeDisputes(merchants, daily);
  const evidence = makeEvidence(merchants, disputes);
  const idx = (key: string) => merchants.findIndex((m) => m.key === key);
  let evN = evidence.length;
  const addEvidence = (merchant: number, type: string, off: number, text: string): number => {
    evN += 1;
    evidence.push({ n: evN, merchant, dispute: null, type, off, text });
    return evN;
  };

  // Scores: one result per merchant on its last day of data, plus one six months earlier.
  const scores: ScoreRow[] = [];
  const bandNow: Band[] = [];
  merchants.forEach((m, mi) => {
    const asOf = m.endOffset + 1;
    const p = scoreFor(m, metricsAt(mi, daily, disputes, asOf), asOf);
    const total = totalPoints(p);
    bandNow.push(bandForTotal(total));
    scores.push({ merchant: mi, off: m.status === "active" ? -1 : m.endOffset - 20, points: p, total, band: bandForTotal(total) });
    if (m.tenureDays + asOf > 240) {
      const earlier = asOf - 180;
      const p2 = scoreFor(m, metricsAt(mi, daily, disputes, earlier), earlier);
      scores.push({ merchant: mi, off: earlier - 1, points: p2, total: totalPoints(p2), band: bandForTotal(totalPoints(p2)) });
    }
  });

  // Reserves.
  const r = rngFor("reserves");
  const reserves: ReserveRow[] = [];
  const eadOf = (mi: number) => {
    const x = metricsAt(mi, daily, disputes, 0);
    return (x.onlineSales30 / 30) * x.shareLater * x.daysToDelivery + x.reportedValue90 * 0.6 + x.refunds30 + (merchants[mi]?.negativeBalance ?? 0);
  };
  merchants.forEach((m, mi) => {
    if (m.status !== "active" || m.story) return;
    const band = bandNow[mi] as Band;
    const chance = { A: 0, B: 0.25, C: 0.7, D: 0.85, E: 0.9 }[band];
    if (r() >= chance) return;
    const target = eadOf(mi) * DEFAULT_THRESHOLDS.coverage[band];
    const balance = Math.round((target * between(r, 0.25, 1.15)) / 50) * 50;
    if (balance <= 0) return;
    const rolling = r() < 0.6;
    reserves.push({ merchant: mi, type: rolling ? "rolling" : "fixed", percentage: rolling ? pick(r, [0.05, 0.08, 0.1, 0.15]) : 0, daysHeld: rolling ? pick(r, [30, 60, 90]) : 0, balance });
  });
  reserves.push(
    { merchant: idx("fjord"), type: "fixed", percentage: 0, daysHeld: 0, balance: 12000 },
    { merchant: idx("lumen"), type: "rolling", percentage: 0.1, daysHeld: 30, balance: 30000 },
    { merchant: idx("brisson"), type: "fixed", percentage: 0, daysHeld: 0, balance: 8000 },
    { merchant: idx("pulsegear"), type: "rolling", percentage: 0.05, daysHeld: 30, balance: 2400 },
    { merchant: idx("kinoa"), type: "rolling", percentage: 0.05, daysHeld: 30, balance: 500 },
  );

  // Decisions: 15 past ones with full trails, two waiting for a checker, and the stale Fjord draft.
  const d = rngFor("decisions");
  const decisions: DecisionRow[] = [];
  const drafts: DraftRow[] = [];
  const audit: AuditRow[] = [];
  const ref = (n: number) => `DEC-${String(n).padStart(4, "0")}`;
  const evRef = (n: number) => `EV-${String(n).padStart(4, "0")}`;
  const riskier = merchants.map((m, i) => ({ m, i })).filter(({ m, i }) => m.status === "active" && !m.story && ["C", "D", "E"].includes(bandNow[i] as Band));
  const outcomes: DecisionRow["status"][] = ["Approved", "Approved", "Returned", "Approved", "Rejected", "Approved", "Approved", "Returned", "Approved", "Rejected", "Approved", "Approved", "Returned", "Approved", "Rejected"];
  const kinds = ["reserve", "reserve", "limit", "payout_delay", "reserve", "close_account", "reserve", "limit", "reserve", "payout_delay"];
  const makerReasons: Record<string, string[]> = {
    reserve: ["Future-delivery exposure is well above the reserve held, and the merchant's band moved up this quarter.", "Delivery times have lengthened while the reserve stayed flat; the target for this band is not met."],
    limit: ["Online sales doubled in six weeks without a matching rise in deliveries; a monthly cap keeps exposure inside the reserve."],
    payout_delay: ["Refunds are running ahead of sales on some days; a short payout delay covers the gap without holding a fixed amount."],
    close_account: ["Three reserve requests went unanswered and the dispute ratio has stayed above the act line for two months."],
  };
  const reviewReasons: Record<string, string[]> = {
    Approved: ["Figures checked against the sales feed; the reserve matches the band target.", "Agreed. The exposure calculation is current and the reason is specific."],
    Returned: ["The snapshot predates the merchant's largest sales week. Refresh the figures and resubmit.", "The evidence ID for the delivery times is missing. Add it and resubmit."],
    Rejected: ["The exposure is already covered by the reserve held. No change needed.", "The merchant shipped the backlog last week; the case no longer stands."],
  };
  // What was approved is what is in force today.
  const applyTerms = (mi: number, p: Record<string, unknown>, since: number) => {
    const at = reserves.findIndex((x) => x.merchant === mi);
    const now: ReserveRow = reserves[at] ?? { merchant: mi, type: "fixed", percentage: 0, daysHeld: 0, balance: 0 };
    const last30 = daily.filter((x) => x.merchant === mi && x.channel !== "invoice" && x.off >= -30);
    const sales = last30.reduce((s, x) => s + x.sales, 0) / 30;
    const payout = Math.max(0, sales - last30.reduce((s, x) => s + x.refunds, 0) / 30);
    const next: ReserveRow | null =
      p["type"] === "fixed" ? { ...now, type: "fixed", percentage: 0, daysHeld: 0, balance: p["amount"] as number }
      : p["type"] === "rolling" ? { ...now, type: "rolling", percentage: p["percentage"] as number, daysHeld: p["daysHeld"] as number, balance: round2(sales * (p["percentage"] as number) * Math.min(-since, p["daysHeld"] as number)) }
      : typeof p["days"] === "number" ? { ...now, balance: round2(now.balance + payout * p["days"]), payoutDelayDays: p["days"] }
      : null;
    if (!next) return;
    if (at >= 0) reserves[at] = next;
    else reserves.push(next);
  };
  outcomes.forEach((status, k) => {
    const n = k + 1;
    const kind = kinds[k % kinds.length] as string;
    const createdOff = -150 + k * 9 + intBetween(d, 0, 3);
    // An approved closure is about a merchant that did stop trading within days of it.
    const mi = kind === "close_account" ? merchants.findIndex((m) => m.status === "closed" && m.endOffset > createdOff && m.endOffset <= createdOff + 10) : (riskier[(k * 7) % riskier.length]?.i ?? -1);
    if (mi < 0) throw new Error("no merchant for decision");
    const ead = Math.max(2000, eadOf(mi));
    const amount = Math.round((ead * DEFAULT_THRESHOLDS.coverage[bandNow[mi] as Band]) / 100) * 100 || 1500;
    const proposal: Record<string, unknown> =
      kind === "reserve" ? (k % 2 === 0 ? { type: "fixed", amount } : { type: "rolling", percentage: 0.1, daysHeld: 60 })
      : kind === "limit" ? { monthlySalesLimit: Math.round((ead * 1.5) / 500) * 500 }
      : kind === "payout_delay" ? { days: pick(d, [3, 5, 7]) }
      : { action: "close_account" };
    const ev = addEvidence(mi, "sales_feed_snapshot", createdOff - 1, `Sales feed snapshot used for ${ref(n)}: 30-day online sales, share delivered later and days to delivery.`);
    const maker = n === SELF_APPROVAL ? PEOPLE.lead : k % 4 === 3 ? PEOPLE.analyst2 : PEOPLE.analyst;
    const checker = k % 5 === 4 || n === SELF_APPROVAL ? PEOPLE.owner : PEOPLE.lead;
    const reason = pick(d, makerReasons[kind] ?? [""]);
    const reviewReason = pick(d, reviewReasons[status] ?? [""]);
    // One draft waited eight days, was refused for its old data, then refreshed and submitted.
    const draftedOff = n === STALE_ATTEMPT ? createdOff - 8 : createdOff;
    decisions.push({ n, merchant: mi, kind, proposal, evidence: [ev], snapshotOff: createdOff - 1, snapshot: null, reason, maker, checker, status, reviewReason, createdOff: draftedOff, submittedOff: createdOff, decidedOff: createdOff + 1, draft: null });
    audit.push(
      { off: draftedOff, time: "09:12", actor: maker, action: "decision.created", entity: "decision", entityRef: ref(n), merchant: mi, before: null, after: { status: "Draft", kind, proposal }, reason },
      { off: createdOff, time: "09:40", actor: maker, action: "decision.submitted", entity: "decision", entityRef: ref(n), merchant: mi, before: { status: "Draft" }, after: { status: "Submitted", evidence: [evRef(ev)] }, reason },
      { off: createdOff + 1, time: "14:05", actor: checker, action: `decision.${status.toLowerCase()}`, entity: "decision", entityRef: ref(n), merchant: mi, before: { status: "Submitted" }, after: { status }, reason: reviewReason },
    );
    if (n === STALE_ATTEMPT) {
      audit.push(
        { off: createdOff, time: "09:21", actor: maker, action: "decision.blocked", entity: "decision", entityRef: ref(n), merchant: mi, before: { status: "Draft" }, after: { attempted: "submit", blocks: ["stale_snapshot"], detail: [{ age: 9, max: DEFAULT_THRESHOLDS.snapshotMaxAgeDays }] }, reason: "Submission refused: the data snapshot was 9 days old." },
        { off: createdOff, time: "09:33", actor: maker, action: "decision.updated", entity: "decision", entityRef: ref(n), merchant: mi, before: { status: "Draft", snapshot_age_days: 9 }, after: { status: "Draft", snapshot_age_days: 1, proposal }, reason },
      );
    }
    if (n === SELF_APPROVAL) {
      audit.push({ off: createdOff, time: "11:20", actor: maker, action: "decision.blocked", entity: "decision", entityRef: ref(n), merchant: mi, before: { status: "Submitted" }, after: { attempted: "approve", blocks: ["same_person"], detail: [{}] }, reason: "Approval refused: maker and checker were the same person." });
    }
    if (status === "Approved") applyTerms(mi, proposal, createdOff + 1);
  });
  // Threshold changes need two people: one already in force, one waiting for a second person.
  const settingChanges: SeedData["settingChanges"] = [{ key: "nw_min_events", oldValue: 3, newValue: 5, reason: "At three events, one bad week flags a merchant with no pattern behind it. Five keeps the early warning and cuts the noise.", maker: PEOPLE.owner, createdOff: -1 }];
  audit.push(
    { off: -41, time: "16:30", actor: PEOPLE.owner, action: "setting.proposed", entity: "setting", entityRef: "nw_act", merchant: null, before: { value: 0.01 }, after: { value: 0.009 }, reason: "Act earlier: two merchants crossed 1% before a reserve was agreed." },
    { off: -40, time: "10:02", actor: PEOPLE.lead, action: "setting.approved", entity: "setting", entityRef: "nw_act", merchant: null, before: { value: 0.01 }, after: { value: 0.009 }, reason: "Checked against the last six months: it would have warned us three weeks earlier." },
    ...settingChanges.map((c) => ({ off: c.createdOff, time: "17:10", actor: c.maker, action: "setting.proposed", entity: "setting", entityRef: c.key, merchant: null, before: { value: c.oldValue }, after: { value: c.newValue }, reason: c.reason })),
  );

  // Fjord Getaways: the stale AI draft and the draft decision built on it.
  const fj = idx("fjord");
  const evSales = addEvidence(fj, "sales_feed_snapshot", -11, "Sales feed snapshot: online sales averaged €3,200 a day over the 30 days to the snapshot date.");
  const evBookings = addEvidence(fj, "booking_export", -11, "Booking export: 60% of online sales are for trips delivered later, on average 45 days ahead.");
  const evReserve = addEvidence(fj, "reserve_statement", -11, "Reserve statement: fixed reserve, balance €12,000.");
  const fjText = [
    "Fjord Getaways sells travel online and joined Northwind two months ago [field:merchants.onboarded_on].",
    `Online sales averaged €3,200 a day over the 30 days to the snapshot date [${evRef(evSales)}].`,
    `60% of those sales are for trips delivered later, on average 45 days ahead [${evRef(evBookings)}].`,
    "Future-delivery exposure is therefore €86,400 [field:exposure.future_delivery].",
    `The reserve held is €12,000 [${evRef(evReserve)}].`,
    "The merchant is in band D, where the coverage target is 50% [field:score_results.band].",
    "A fixed reserve of €43,200 would meet that target [field:exposure.target_reserve].",
    "Missing: supplier confirmation that the booked trips have been paid for.",
  ].join(" ");
  const fjSnapshot = { avgDailyOnlineSales30: 3200, shareDeliveredLater: 0.6, avgDaysToDelivery: 45, reserveHeld: 12000, band: "D", ead: 86400, targetReserve: 43200 };
  drafts.push({ n: 1, merchant: fj, kind: "decision_memo", text: fjText, cited: [evSales, evBookings, evReserve], snapshotOff: -11, snapshot: fjSnapshot, status: "pending", by: PEOPLE.analyst, createdOff: -11 });
  decisions.push({ n: 16, merchant: fj, kind: "reserve", proposal: { type: "fixed", amount: 43200 }, evidence: [evSales, evBookings, evReserve], snapshotOff: -11, snapshot: fjSnapshot, reason: null, maker: PEOPLE.analyst, checker: null, status: "Draft", reviewReason: null, createdOff: -11, decidedOff: null, draft: 1 });
  audit.push(
    { off: -11, time: "10:26", actor: PEOPLE.analyst, action: "ai_draft.created", entity: "ai_draft", entityRef: "Fjord Getaways", merchant: fj, before: null, after: { kind: "decision_memo", cited: [evRef(evSales), evRef(evBookings), evRef(evReserve)] }, reason: null },
    { off: -11, time: "10:41", actor: PEOPLE.analyst, action: "decision.created", entity: "decision", entityRef: ref(16), merchant: fj, before: null, after: { status: "Draft", kind: "reserve", proposal: { type: "fixed", amount: 43200 } }, reason: null },
  );

  // Two proposals waiting for a checker.
  const lu = idx("lumen");
  const evLumen = addEvidence(lu, "event_calendar", -2, "Event calendar: the festival takes place in 24 days; every ticket sold is delivered on that date.");
  const evLumenSales = addEvidence(lu, "sales_feed_snapshot", -1, "Sales feed snapshot: online ticket sales have risen each week for the last three weeks.");
  decisions.push({ n: 17, merchant: lu, kind: "reserve", proposal: { type: "rolling", percentage: 0.25, daysHeld: 30 }, evidence: [evLumen, evLumenSales], snapshotOff: -1, snapshot: null, reason: "All ticket sales fall due on one date 24 days away, and sales are still climbing. A higher rolling reserve until the festival has taken place.", maker: PEOPLE.analyst, checker: null, status: "Submitted", reviewReason: null, createdOff: -1, decidedOff: null, draft: null });
  const br = idx("brisson");
  const evBrisson = addEvidence(br, "order_book", -2, "Order book: 11 open made-to-order pieces, average lead time 75 days, deposits taken in full.");
  decisions.push({ n: 18, merchant: br, kind: "reserve", proposal: { type: "fixed", amount: 20000 }, evidence: [evBrisson], snapshotOff: -2, snapshot: null, reason: "Mr Brisson takes full payment up front and delivers 75 days later. He has no disputes, so I propose a fixed amount he can plan for rather than a percentage of every sale.", maker: PEOPLE.analyst2, checker: null, status: "Submitted", reviewReason: null, createdOff: -1, decidedOff: null, draft: null });
  for (const n of [17, 18]) {
    const dec = decisions.find((x) => x.n === n) as DecisionRow;
    audit.push(
      { off: dec.createdOff, time: n === 17 ? "11:02" : "15:44", actor: dec.maker, action: "decision.created", entity: "decision", entityRef: ref(n), merchant: dec.merchant, before: null, after: { status: "Draft", kind: dec.kind, proposal: dec.proposal }, reason: dec.reason },
      { off: dec.createdOff, time: n === 17 ? "11:20" : "16:05", actor: dec.maker, action: "decision.submitted", entity: "decision", entityRef: ref(n), merchant: dec.merchant, before: { status: "Draft" }, after: { status: "Submitted" }, reason: dec.reason },
    );
  }
  // PulseGear: evidence for the card-testing burst.
  const pg = idx("pulsegear");
  addEvidence(pg, "payment_log", -1, "Payment log: 412 failed online payments yesterday, most under €5, from 380 different cards.");
  addEvidence(pg, "payment_log", -2, "Payment log: 96 failed online payments the day before, same pattern of small amounts.");
  // Kinoa Box.
  addEvidence(idx("kinoa"), "support_export", -3, "Support inbox export: 31 messages this month containing the words \"I cancelled\".");
  audit.sort((a, b) => a.off - b.off || a.time.localeCompare(b.time));

  return { anchor, merchants, daily, disputes, evidence, scores, reserves, decisions, drafts, audit, settings: makeSettings(), settingChanges };
}
