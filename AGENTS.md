<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Floodmark architecture
- Keep every risk formula and decision validation in `src/lib/risk` as pure functions with unit tests; screens and server checks share them.
- Cloud Auth owns invite-only accounts; roles live in `user_roles`, and only the server `OWNER_EMAIL` secret establishes the owner.
- The demo uses its own workspace and anonymous RLS reads only; never send a demo write to the server or treat demo role selection as authenticated authority. What a visitor does is kept in memory by `src/lib/desk/sandbox.ts`.
- Every action goes through `useDeskFn`: the server version and the demo version (`sandbox-actions.ts`) must apply the same rules and write the same log entries. Change both together.
- Scheme codes, stages and time limits live in `src/lib/risk/scheme.ts` with their sources. `disputes.reply_deadline` is Northwind's own earlier date, not the scheme's limit. Steps after a reply are append-only `dispute.step` audit entries; the dispute row changes only when the case ends.
- `purchase_history` evidence means Visa's Compelling Evidence 3.0 is met: it can only be filed through `addPurchaseHistory`, which runs `checkCe3` (`src/lib/risk/ce3.ts`). It replaces the 3-D Secure record on the checklist.
- An early refund removes the dispute from Visa's ratio, never the fraud report (`src/lib/risk/prevention.ts`). Fees there are published list prices the reader can change.
- Dispute advice compares amount × win rate with the cost of a reply (`REPLY_COST_EUR`, a Northwind assumption). Group actions still create one decision and one log entry per dispute.
- Privileged actions live in server-only helpers called by validated server functions; financial decision reviews and access changes commit atomically with their audit entry.
- Visible interface text belongs in `src/i18n/en.ts` and `fr.ts`; proper names and stored evidence are data, not interface copy.
- Design for laptop and desktop first (1366 to 1920 px wide). Narrower windows must stay usable, but they never decide the layout.
- Scheme rules that are only reported by payment companies (Mastercard from April 2027, Visa's fee) are marked as reported on the screen. When you confirm one in a scheme's own document, change the mark, the source and `PROGRAMMES.checkedOn` together.
- Delivery triggers prepare raises (`src/lib/desk/raises.ts`), they never raise a reserve by themselves: the ordinary proposal and approval follow. The server works the raises out again. Sole traders are never in the batch, because their reason has to be written by a person.
- Scam alerts have no table: `scam.*` audit entries, read by `src/lib/desk/scam-log.ts`. The 72 hours run from when the trigger was met to the START of the investigation (Mastercard Security Rules 7.2.1); there is no deadline to finish. The server reads the approval trigger from the figures itself. Do not describe the refund list as a trigger: Mastercard counts purchases, Floodmark holds euros.
- The card-testing simulator (`src/lib/risk/card-testing.ts`) uses a fixed random seed, so the same address always shows the same result. It runs in the browser and stores nothing; "Save as a note" writes an ordinary merchant note.
- Improvement plans have no table: `remediation.*` audit entries, read by `src/lib/desk/remediation-log.ts`. Months are never stored, only the starting ratios: `planProgress` counts them again from daily totals and disputes. The views move all synthetic dates forward every day, so a past month's figures can shift a little; never name a fixed merchant as an example (`exampleCandidates` finds one).
- Closures have no table: `closure.*` audit entries, read by `src/lib/desk/closure-log.ts`. The amount of a release is worked out on the server. Releases never lower the stored reserve balance, so what is left is always the reserve minus the releases on record; pass a closure through `withReserveOf` before using its figures.
- Where fraud is suspected the closure letter gives no reason and never mentions a report, MATCH or Mastercard. A test checks this in both languages. Do not add a hint for the merchant there.
- In the demo a visitor may turn the calendar forward on the closures page (`on`). The server ignores it.
- Credit reviews have no table: `credit.submitted` and `credit.decided` are audit entries, read by `src/lib/desk/credit-log.ts`. The desk's figures, the result and the standard terms are worked out on the server, never taken from the caller. The log cannot be emptied and a sole trader's accounts are personal data, so real accounts would need a table with a deletion date first.
- The ratio lines, limits and validity in `src/lib/risk/credit.ts` are Northwind assumptions; the supervisors cited on the page set none.
- An approved credit review does not change a reserve. It links to the calculator, where the usual two people decide.
- Quality checks have no table: `quality.scored` and `quality.agreed` are audit entries, read by `src/lib/desk/quality-log.ts`. Keep a reviewer's marks and note out of every screen, the audit log included, until the second reviewer is done. The hiding is on screen only: the rows themselves are readable by the workspace.
- The quality sample is drawn from the month and the reference (`drawSample`), so it can be repeated. Never use `Math.random` there.
- Notes and tasks have no table either: `note.added`, `task.added`, `task.changed` and `task.done` are append-only audit entries, and `src/lib/desk/task-log.ts` derives what a task looks like now. Server and demo build the entries with the same functions there.
- A drill scenario is a `Shock` (sales, refunds, delivery slip, fraud) in `src/lib/risk/drill.ts`; the named ones are fixed shocks and the custom one travels in the address as `with`. The shared image is drawn from the hidden printed page (`ShareDrill.tsx`), so both say the same.
- Links to the sister apps live in `src/lib/sister-apps.ts`. They open a matching list, never "the same" merchant: each app has its own fictional data.
- Reviews have no table: a completed review is an append-only `review.completed` audit entry, and `review-plan.ts` derives every next date from the log, the decisions and the band. Intervals and triggers live in `src/lib/risk/review.ts`.
- Every new table or view needs its rights taken back in its own migration: the hosted database grants all of them to visitors and signed-in users by default. The database tests fail if one is left (`0005_least_rights.sql`).
- Example dates in the demo must move on with it. `v_disputes` does not shift `sent_at` and no view shifts dates inside `after`, so an example reply is dated by its `dispute.sent` log entry (`withSentDates`) and an example task has `due_in` days instead of `due_on` (`withDueDay`), both in `src/lib/desk/load.ts`. The live demo is the generator's output plus the scripts in `scripts/seed/history`: a fresh seed needs the same corrections.
- A once-a-day pg_cron job (`keep-demo-awake`, migration 0007) stops Lovable pausing the database after about 7 idle days, because a visitor to the public demo cannot wake it. Keep it while the demo is live. The migration skips itself where pg_cron does not exist, as in the database tests.
