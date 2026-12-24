/**
 * A card-testing attack, played minute by minute against the limits a merchant can set. Nothing here comes from a real
 * attack: the shape of the attacks, the habits of real customers and what a robot check catches are Northwind
 * assumptions. The same choices always give the same result.
 */
export const ATTACKS = ["single", "spread", "guess"] as const;
export type Attack = (typeof ATTACKS)[number];
export const ATTACK_SIZES = [500, 2_000, 10_000] as const;
export const ATTACK_HOURS = [1, 3, 12] as const;
export const LIMITS = ["address", "card", "bank", "robot"] as const;
export type Limit = (typeof LIMITS)[number];
/** A number for each limit; 0 means it is off. */
export type Limits = Record<Limit, number>;
export const NO_LIMITS: Limits = { address: 0, card: 0, bank: 0, robot: 0 };
/**
 * address: tries from one address in an hour. card: tries on one card in a day. bank: declines in an hour on cards that
 * begin with the same digits. robot: declines at the shop in ten minutes, before everyone gets a robot check for an hour.
 */
export const START_LIMITS: Limits = { address: 5, card: 4, bank: 10, robot: 10 };
export const LIMIT_RANGE: Record<Limit, readonly [min: number, max: number]> = { address: [1, 30], card: [1, 15], bank: [3, 60], robot: [3, 60] };

export const CARD_TESTING = {
  /** Share of cards that turn out to work: on a bought list, and when details are guessed. */
  worksList: 0.1,
  worksGuess: 0.01,
  /** Tries before a spread attack moves to a new address, and guesses made on one card. */
  triesPerAddress: 4,
  guessesPerCard: 50,
  /** Robots that still get past a robot check, and customers who give up at one. */
  robotsPass: 0.1,
  customersGiveUp: 0.05,
  /** Customers who mistype once, customers who need several tries, and customers who share an address. */
  mistypeOnce: 0.12,
  mistypeOften: 0.02,
  sharedAddress: 0.05,
  /** What the thief charges to test a card. */
  amount: 1,
  startMinute: 120,
  /** Mastercard, Europe: per try once a card has been declined more than ten times in 24 hours. */
  mcRetryFee: 0.55,
  mcFreeDeclines: 10,
  /** Visa's excessive-enumeration line: both have to be reached in a month. */
  visaShare: 0.2,
  visaCount: 300_000,
} as const;
export const CARD_TESTING_SOURCES = {
  checkedOn: "2026-12-25",
  stripe: "https://docs.stripe.com/disputes/prevention/card-testing",
  visa: "https://corporate.visa.com/content/dam/VCOM/corporate/visa-perspectives/security-and-trust/documents/visa-acquirer-monitoring-program-fact-sheet-2025.pdf",
  mastercard: "https://www.checkout.com/docs/funds-management/reconcile-with-checkout-com/scheme-fee-adjustments",
} as const;

/** A small repeatable random generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface Try {
  /** Minutes from the start of the month. */
  at: number;
  /** The customer this try belongs to, or null for the thief. */
  customer: number | null;
  address: string;
  card: string;
  /** The first digits, which name the bank. */
  bank: number;
  visa: boolean;
  approved: boolean;
}
export interface Shop {
  onlinePayments30: number;
  visaShare: number;
}
export interface AttackPlan {
  attack: Attack;
  size: number;
  hours: number;
}
const DAY = 1440;
const CUSTOMER_BANKS = 20;
const ALL_BANKS = 300;

/** A month of ordinary customers. Some mistype their card and some sit in the same office. */
export function customers(shop: Shop, days = 30): Try[] {
  const rnd = random(7);
  const out: Try[] = [];
  const count = Math.round((shop.onlinePayments30 * days) / 30);
  for (let i = 0; i < count; i++) {
    // Most people shop between eight and midnight.
    const at = Math.floor(rnd() * days) * DAY + (rnd() < 0.9 ? 480 + rnd() * 960 : rnd() * 480);
    const r = rnd();
    const wrong = r < CARD_TESTING.mistypeOften ? 2 + Math.floor(rnd() * 3) : r < CARD_TESTING.mistypeOften + CARD_TESTING.mistypeOnce ? 1 : 0;
    const address = rnd() < CARD_TESTING.sharedAddress ? `office${Math.floor(rnd() * 5)}` : `home${i}`;
    const same = { customer: i, address, card: `c${i}`, bank: Math.floor(rnd() * CUSTOMER_BANKS), visa: rnd() < shop.visaShare };
    for (let k = 0; k <= wrong; k++) out.push({ ...same, at: at + k * 1.5, approved: k === wrong });
  }
  return out.sort((a, b) => a.at - b.at);
}

export function thief(plan: AttackPlan, shop: Shop): Try[] {
  const rnd = random(11);
  const out: Try[] = [];
  const length = plan.hours * 60;
  let card = { card: "", bank: 0, visa: true };
  for (let i = 0; i < plan.size; i++) {
    const guess = plan.attack === "guess";
    if (!guess || i % CARD_TESTING.guessesPerCard === 0) card = { card: `t${i}`, bank: guess ? 3 : Math.floor(rnd() * ALL_BANKS), visa: rnd() < shop.visaShare };
    out.push({
      at: CARD_TESTING.startMinute + (i / plan.size) * length, customer: null, ...card,
      address: plan.attack === "single" ? "thief" : `bot${Math.floor(i / CARD_TESTING.triesPerAddress)}`,
      approved: rnd() < (guess ? CARD_TESTING.worksGuess : CARD_TESTING.worksList),
    });
  }
  return out;
}

/** Counts what happened under one key within a sliding window. */
class Counter {
  private seen = new Map<string | number, number[]>();
  constructor(private readonly minutes: number) {}
  count(key: string | number, at: number): number {
    const list = this.seen.get(key);
    if (!list) return 0;
    let old = 0;
    while (old < list.length && list[old]! <= at - this.minutes) old++;
    if (old) list.splice(0, old);
    return list.length;
  }
  add(key: string | number, at: number): void {
    const list = this.seen.get(key);
    if (list) list.push(at);
    else this.seen.set(key, [at]);
  }
}

export interface Run {
  /** The thief's tries that reached the banks, in twelve equal steps of the attack, and how many he made in each. */
  steps: Array<{ tried: number; through: number }>;
  tried: number;
  through: number;
  /** Cards the thief now knows to work. Each one is also a payment the shop has to refund. */
  found: number;
  stoppedBy: Record<Limit, number>;
  /** Payments the bank refused, customers' included: what the next morning's alert sees. */
  declines: number;
  visaTries: number;
  retryFees: number;
  customers: number;
  customersStopped: number;
}

/** Runs the tries past the limits in the order they arrive. A try that is stopped never reaches the bank. */
export function play(tries: readonly Try[], limits: Limits, hours = 1): Run {
  const rnd = random(23);
  const byAddress = new Counter(60);
  const byCard = new Counter(DAY);
  const byBank = new Counter(60);
  const byShop = new Counter(10);
  const cardDeclines = new Counter(DAY);
  let checkUntil = -1;
  const run: Run = {
    steps: Array.from({ length: 12 }, () => ({ tried: 0, through: 0 })), tried: 0, through: 0, found: 0, stoppedBy: { address: 0, card: 0, bank: 0, robot: 0 }, declines: 0, visaTries: 0, retryFees: 0, customers: 0, customersStopped: 0,
  };
  const paid = new Set<number>();
  const seen = new Set<number>();
  for (const x of tries) {
    const bot = x.customer === null;
    // Drawn for every try, so that changing one limit never changes the luck of the others.
    const luck = rnd();
    const over = (key: Limit, n: number) => limits[key] > 0 && n >= limits[key];
    if (over("robot", byShop.count("shop", x.at))) checkUntil = x.at + 60;
    const by: Limit | null = over("address", byAddress.count(x.address, x.at))
      ? "address"
      : over("card", byCard.count(x.card, x.at))
        ? "card"
        : over("bank", byBank.count(x.bank, x.at))
          ? "bank"
          : x.at < checkUntil && (bot ? luck >= CARD_TESTING.robotsPass : luck < CARD_TESTING.customersGiveUp)
            ? "robot"
            : null;
    byAddress.add(x.address, x.at);
    byCard.add(x.card, x.at);
    if (!bot) seen.add(x.customer!);
    const step = bot ? run.steps[Math.min(11, Math.floor(((x.at - CARD_TESTING.startMinute) / (hours * 60)) * 12))]! : null;
    if (step) {
      run.tried++;
      step.tried++;
    }
    if (by) {
      if (bot) run.stoppedBy[by]++;
      continue;
    }
    if (step) {
      run.through++;
      step.through++;
      if (x.visa) run.visaTries++;
      if (!x.visa && cardDeclines.count(x.card, x.at) > CARD_TESTING.mcFreeDeclines) run.retryFees += CARD_TESTING.mcRetryFee;
    }
    if (x.approved) {
      if (bot) run.found++;
      else paid.add(x.customer!);
    } else {
      run.declines++;
      byBank.add(x.bank, x.at);
      byShop.add("shop", x.at);
      cardDeclines.add(x.card, x.at);
    }
  }
  run.customers = seen.size;
  run.customersStopped = seen.size - paid.size;
  return run;
}

export interface AttackResult {
  before: Run;
  after: Run;
  /** The same limits over a month without any attack. */
  month: Run;
  /** The thief's share of the shop's Visa tries this month, before and after. */
  visaShare: { before: number; after: number };
}
export function simulateAttack(shop: Shop, plan: AttackPlan, limits: Limits): AttackResult {
  const all = customers(shop);
  const day = [...all.filter((x) => x.at < DAY), ...thief(plan, shop)].sort((a, b) => a.at - b.at);
  const [before, after] = [play(day, NO_LIMITS, plan.hours), play(day, limits, plan.hours)];
  const own = all.filter((x) => x.visa).length;
  const share = (n: number) => (n ? n / (n + own) : 0);
  return { before, after, month: play(all, limits), visaShare: { before: share(before.visaTries), after: share(after.visaTries) } };
}
export const stoppedShare = (r: Run): number => (r.tried ? 1 - r.through / r.tried : 0);
/** Above this the attack is no longer worth the thief's time, below half it hardly notices. */
export const verdictOf = (share: number): "stopped" | "slowed" | "through" => (share >= 0.95 ? "stopped" : share >= 0.5 ? "slowed" : "through");

/** Each limit on its own against each attack: no single one stops them all. */
export function limitTable(shop: Shop, size: number, hours: number, limits: Limits): Array<{ limit: Limit; at: number; stopped: Record<Attack, number>; customers: number }> {
  const all = customers(shop);
  const attacks = ATTACKS.map((attack) => [attack, thief({ attack, size, hours }, shop)] as const);
  return LIMITS.map((limit) => {
    const at = limits[limit] || START_LIMITS[limit];
    const only = { ...NO_LIMITS, [limit]: at };
    return { limit, at, stopped: Object.fromEntries(attacks.map(([a, tries]) => [a, stoppedShare(play(tries, only, hours))])) as Record<Attack, number>, customers: play(all, only).customersStopped };
  });
}
