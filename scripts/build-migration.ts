/** Builds the full schema SQL: db/schema.sql plus one database function per saved query. */
import { readFileSync, writeFileSync } from "node:fs";
import { SAVED_QUERIES } from "../src/lib/desk/sql-library";

let sql = readFileSync("db/schema.sql", "utf8");
sql += "\n-- ---------------------------------------------------------------------------\n-- SQL library: five saved read-only queries (text kept in src/lib/desk/sql-library.ts).\n-- ---------------------------------------------------------------------------\n";
for (const q of SAVED_QUERIES) {
  const cols = q.columns.map((c) => `${c.name} ${c.type}`).join(", ");
  sql += `create function public.${q.fn}(p_ws uuid) returns table (${cols})\nlanguage sql stable security invoker set search_path = public as $q$\n${q.sql.replaceAll(":workspace", "p_ws")}\n$q$;\ngrant execute on function public.${q.fn}(uuid) to anon, authenticated, service_role;\n\n`;
}
writeFileSync(process.argv[2] ?? "/tmp/floodmark-migration.sql", sql);
