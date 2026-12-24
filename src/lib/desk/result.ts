import type { Block } from "@/lib/risk";

/** What a server function returns: either the data or a reason the screen can explain. */
export type ErrorCode = "forbidden" | "not_found" | "invalid" | "failed" | "blocked" | "duplicate" | "uncited" | "locked" | "pending";
export type Result<T> = { ok: true; data: T } | { ok: false; error: ErrorCode; blocks?: Block[]; detail?: string };
export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const fail = (error: ErrorCode, extra: { blocks?: Block[]; detail?: string } = {}): Result<never> => ({ ok: false, error, ...extra });
