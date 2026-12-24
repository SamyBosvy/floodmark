/**
 * The desks Floodmark takes figures from. Each is its own public demo with its own fictional customers, so a link opens
 * the matching list there, never "the same" merchant.
 */
const KYC = "https://kycdesk.samybosvy.com";
const VITALS = "https://vitals.samybosvy.com";
const REDRESS = "https://redress.samybosvy.com";

/** Vitals' own bands: green from 70, amber from 40, red below. */
export const healthBand = (score: number): "green" | "amber" | "red" => (score >= 70 ? "green" : score >= 40 ? "amber" : "red");

export const SISTER_APPS = [
  { key: "kyc", name: "KYC Desk", url: KYC },
  { key: "vitals", name: "Vitals", url: VITALS },
  { key: "redress", name: "Redress", url: REDRESS },
] as const;

export const kycCases = (tier: string) => `${KYC}/cases?risk=${encodeURIComponent(tier.toLowerCase())}`;
export const vitalsAccounts = (score: number) => `${VITALS}/demo/accounts?band=${healthBand(score)}`;
/** Redress asks for a role before it opens, so the link stops at that choice. */
export const redressDemo = `${REDRESS}/#demo`;
