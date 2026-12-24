export type SqlTokenKind = "keyword" | "function" | "string" | "number" | "parameter" | "comment" | "text";
export interface SqlToken {
  kind: SqlTokenKind;
  text: string;
}
const KEYWORDS = new Set("with as select from where and or not in is null group by order limit join left right inner cross on case when then else end distinct filter desc asc nulls last first union all having interval".split(" "));
// A cast (::date) is taken before a parameter (:workspace), so it is not read as one.
const PATTERN = /(--[^\n]*)|('(?:[^']|'')*')|(::\w+)|(:\w+)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|(\s+|[^\w\s])/g;

/** Splits a query for colouring. Joined back together, the tokens are the query, character for character. */
export function sqlTokens(sql: string): SqlToken[] {
  const out: SqlToken[] = [];
  for (const m of sql.matchAll(PATTERN)) {
    const text = m[0];
    const kind: SqlTokenKind = m[1] ? "comment" : m[2] ? "string" : m[4] ? "parameter" : m[5] ? "number" : m[6] ? (KEYWORDS.has(text.toLowerCase()) ? "keyword" : sql[(m.index ?? 0) + text.length] === "(" ? "function" : "text") : "text";
    const last = out.at(-1);
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  }
  return out;
}
