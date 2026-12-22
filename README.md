# Floodmark Risk Desk

Build "Floodmark", a merchant-risk desk for payments companies. It answers one question: if a merchant collapsed or was flooded with chargebacks today, how much would we lose, and what should we do about it? Risk analysts see the money at risk for each merchant, watch dispute ratios against card-scheme limits, answer chargebacks with evidence, and propose reserves (money held back from payouts) and limits. A second person approves every decision (4-eyes), and every action is logged. AI drafts text from cited evidence; a human makes every decision. Access is invite-only, plus a public read-only demo with fictional data. The interface is in English by default, with a French switch.
 
This is a training and portfolio simulator that uses synthetic data only. It does not connect to Visa, Mastercard, any acquirer, bank or credit bureau, and it never moves money. It must say so on the sign-in page and in the demo banner.
 
TECH
- Lovable Cloud for email/password auth and the database, hosted in the EU (Europe region). Ask me before creating the database if the region is not Europe.
- Row-level security on every table, so each user only sees what their role allows.
- Lovable AI only for the drafting tasks listed in AI RULES, called from server-side functions.
- Desktop-first, fully usable on a phone (read, review queue, approve). Installable PWA.
- Full English/French interface. English is the default; the switch is on the sign-in page and in Settings, and the choice is stored. No visible string is hard-coded outside the translation files.
- Put every formula in one pure, tested module (src/lib/risk), used by both the screens and the server checks. Write unit tests for it, including the acceptance tests at the end of this prompt.
- Add <meta name="robots" content="noindex, nofollow"> on every page.
 
ACCESS (invite-only, build this properly from the start)
- No open registration. An owner-managed allowed_emails table controls who can create an account, enforced server-side.
- The owner is determined ONLY by a server-side secret OWNER_EMAIL = the owner's address, never exposed to the client. Never use a "first registrant becomes owner" rule.
- Roles live in a separate user_roles table and are checked with a security-definer has_role() function:
  - Owner (Head of Risk): settings, thresholds, access, can approve anything they did not propose.
  - Risk Analyst (maker): works merchants and disputes, proposes decisions.
  - Risk Lead (checker): approves or returns proposals.
  - Disputes Specialist: works the dispute queue and evidence.
  - Viewer: read-only.
- Owner-only Access page: invite with a role, change roles, revoke. Every call checks for errors and shows a failure message on error, never a false success. Invites give a copyable link; no email sending in this version.
- Sign-in card with "Sign in" and "Create my account", show/hide password, minimum 8 characters, friendly errors, and a working "Forgot password?" flow to a /reset-password page reachable when signed out.
 
PUBLIC DEMO
- "Open the demo" on the sign-in page needs no account. The visitor picks a role (Risk Analyst, Risk Lead, Disputes Specialist, Auditor) and sees the desk as that role. Auditor is a demo view of the Viewer role that opens on the audit log.
- Demo data lives in a separate demo workspace. Anonymous visitors can only read it, enforced by RLS and not just the interface. Any write shows "The demo is read-only."
- The insolvency drill and the reserve calculator work in the demo, because they calculate in memory and save nothing.
- Permanent banner: "Demo · fictional data · read-only · no real card scheme, bank or merchant".
- All demo dates are stored relative to today, so the demo never looks old. Alert ages, deadlines and data freshness must stay correct on any day.
 
SEED DATA
- Company: "Northwind Payments", a fictional European payments firm (card readers, online checkout, invoicing).
- 150 fictional SMB merchants in France, Belgium, Ireland, the Netherlands, Poland and Portugal. About one third are sole traders. Mix of sectors: restaurants, retail, travel, events, furniture made to order, online courses, subscriptions, electronics, trades.
- 12 months of daily totals per merchant and channel. Generate them with a fixed random seed so results are repeatable, with weekly and seasonal patterns.
- About 600 disputes with realistic reasons, deadlines and outcomes.
- Dispute ratios: most merchants between 0.1% and 0.6%; eight between 0.65% and 1.4%; two above 1.5%.
- 15 past decisions with full audit trails: approved, returned and rejected.
- Six merchants with a story:
  1. "Fjord Getaways", travel agency, the main demo case. Online sales €4,000 a day, 60% delivered later, 45 days ahead, reserve held €12,000, band D. Every other exposure component is zero at baseline. It also has an AI draft built on an 11-day-old snapshot that showed €3,200 a day.
  2. "Lumen Festival Tickets", events: large future-delivery exposure before one date.
  3. "Atelier Brisson", made-to-order furniture, sole trader: long delivery times, few disputes.
  4. "PulseGear", electronics: card-testing attack, a burst of small failed payments.
  5. "Kinoa Box", subscriptions: disputes rising from "I cancelled this".
  6. "Café Mirabelle", restaurant: healthy and low risk, the contrast case.
 
CORE DATA
1. MERCHANTS: name, legal form (company or sole trader), sector and MCC, country, onboarding date, KYC tier (Low, Medium, High, entered as a field labelled "from KYC Desk"), customer health score (0–100, labelled "from Vitals"), status.
2. DAILY TOTALS: merchant, date, channel (card reader, online, invoice), payment count, sales in EUR, refunds, failed payments, share delivered later, average days to delivery, loaded_at.
3. DISPUTES: merchant, network (Visa, Mastercard), type (fraud report, dispute), reason (fraud, not received, not as described, cancelled subscription, duplicate), amount, opened date, reply deadline, status, outcome.
4. EVIDENCE: linked to a dispute, with type, date, short text, and an ID such as EV-0142.
5. RESERVES: merchant, type (rolling, fixed), percentage, days held, balance.
6. SCORE RESULTS: merchant, date, points per factor, band.
7. DECISIONS: merchant, kind (reserve, limit, payout delay, dispute reply, close account), proposal, evidence IDs, data snapshot date, maker, checker, status (Draft, Submitted, Approved, Returned, Rejected), reason.
8. AI DRAFTS: text, cited evidence IDs, snapshot date, accepted / edited / rejected.
9. AUDIT EVENTS: append-only.
10. SETTINGS: every threshold below, each with its value, source, date checked, and whether it is a scheme rule or a Northwind assumption.
 
FORMULAS (show each one in a tooltip, with the merchant's own numbers filled in)
- Future-delivery exposure = average daily online sales (last 30 days) × share delivered later × average days to delivery
- Expected chargebacks = 90-day card sales × 90-day dispute rate by value × (1 − win rate)
- Refund exposure = 30-day sales × refund rate
- Total exposure (EAD) = future-delivery exposure + expected chargebacks + refund exposure + negative balance
- Uncovered = max(0, EAD − reserve held)
- LGD = uncovered ÷ EAD, never below 10% (a Northwind assumption)
- Expected loss = PD × LGD × EAD, where PD comes from the score band
- Target reserve = EAD × coverage target. Default coverage: A 0%, B 10%, C 25%, D 50%, E 80%
- Fraud basis points = fraud-reported value ÷ sales value × 10,000
- Month-end projection = count so far ÷ days elapsed × days in the month
 
FEATURES
1. EXPOSURE (home page): four numbers at the top: total exposure, reserves held, uncovered, expected loss. Below, the ten merchants with the most uncovered exposure, as a bar list with a line showing where the reserve stops. Then "Needs a decision today": at most five items, each with the reason in one sentence.
 
2. MERCHANT PAGE: header with sector, band, legal form, KYC tier and health score. Tabs: Exposure, Disputes, Score, Reserve, Decisions, Log. On the Exposure tab, each component is a row; clicking it opens the source rows behind the number. If the health score is high and the band is D or E, show "Good customer, high risk: do not upsell before the reserve is agreed."
 
3. DISPUTE MONITOR: a table of merchants with this month's ratios and the projected month-end.
   - Visa ratio = (fraud reports + disputes) ÷ settled online card payments in the month. Merchant limit 1.5% with at least 1,500 counted events. Acquirer portfolio lines 0.5% and 0.7%.
   - Mastercard ratio = this month's chargebacks ÷ last month's transactions. Limit: at least 100 chargebacks and 1.5%.
   - Northwind's own earlier warnings: watch at 0.65%, act at 0.9%.
   - Explain in plain words why a small merchant can be far below Visa's event minimum and still be a problem for Northwind's whole portfolio.
   - Card-testing alert when failed payments in a day exceed five times the 30-day average.
 
4. DISPUTE DESK: a queue sorted by reply deadline, red when due within two days. Each reason has an evidence checklist (for example, "not received" needs a delivery record dated after the payment). The reply stays disabled until the required evidence is attached, and the screen says what is missing. "Draft reply" uses AI. A human marks it as sent; nothing leaves the app. Show win rate by reason. If the evidence is weak, recommend accepting the loss and say why.
 
5. RESERVE AND LIMIT DECISIONS: a calculator with live before/after: reserve, uncovered, expected loss, and the effect on the merchant's daily payout. Options: rolling percentage with days held, fixed amount, payout delay, monthly sales limit. The analyst writes a reason and submits. The Risk Lead approves, returns or rejects, always with a reason.
   The server blocks submission AND approval, with a plain explanation, when:
   - the data snapshot is more than 7 days old
   - maker and checker are the same person
   - the merchant is a sole trader and no human reason is written (automated decisions about a person)
   - an AI draft contains a sentence with no evidence
   Every blocked attempt is written to the audit log.
 
6. SCORE: a points table, not machine learning. Eight factors, 0–20 points each: months as a customer, sector, dispute trend, refund rate, sales spike, negative-balance days, days to delivery, KYC tier. Bands by total: A 0–32, B 33–64, C 65–96, D 97–128, E 129–160. Assumed yearly chance of failure: A 0.5%, B 1.5%, C 4%, D 10%, E 25%, labelled "Northwind assumption, not a real default rate" wherever it appears. Show the points as a simple list, biggest first, and the smallest change that would move the merchant down a band. Overrides need a reason and a checker.
 
7. INSOLVENCY DRILL (the signature screen): choose a merchant and a scenario: Merchant fails today, Deliveries stop for 30 days, Card-testing attack, Holiday sales spike. Press "Run the drill". A water level rises against the reserve wall to the size of the exposure; the part above the wall is the uncovered loss, with the figure counting up beside it. Under it: which customers are waiting for deliveries and their value, what the reserve covers, what Northwind pays, and the decisions that would have prevented it. A slider changes the reserve and the water line reacts at once. Offer "Turn this into a proposal". Respect reduced-motion settings by showing the final state directly. This screen must be readable in five seconds.
 
8. AUDIT LOG: every proposal, approval, block, override, AI draft and setting change: who, when, before, after, reason. Inserts only, with no updates or deletes for any role, enforced in the database. Filters and CSV export.
 
9. SQL LIBRARY: five saved read-only queries, each with the question in plain words, the SQL and the result: dispute ratio by merchant and month; ten largest uncovered exposures; win rate by reason; decisions where maker equals checker (must return zero); score band against merchants that later failed in the seed data. Aggregate disputes and daily totals separately before joining them, so nothing is counted twice.
 
10. ABOUT PAGE for recruiters: what the desk does, who does what, a three-minute tour per role, the rules it follows, its limits, screenshots, and "What the AI may do / may not do". It states that this is a portfolio project with simulated data.
 
AI RULES
- AI may draft a decision memo, a notice to the merchant, a dispute reply, and a plain-language explanation of a score. Nothing else.
- AI never sets a score, band, probability, reserve, limit or decision, and never submits, approves or sends.
- Every sentence in a draft cites an evidence ID or a source field. The server checks that each cited ID exists and belongs to that merchant. Uncited sentences are highlighted and block submission.
- Every draft shows the date of the data it used. Drafts are labelled "AI draft, check before use" until a human accepts or edits them. Accept, edit and reject are logged.
- If information is missing, the draft says "Missing: ..." and invents nothing.
- If the AI is unavailable, the desk still works fully, with a blank template instead.
 
DESIGN
- Theme: a harbour gauge on a grey morning. Calm, exact, a little heavy. The high-water line is the one recurring visual idea: a thin horizontal line marking how far a loss could reach, used on the exposure bars and in the drill. Do not decorate anything else with waves.
- Light mode default: background #F4F6F5, surface #FFFFFF, text #14211F, muted text #51625F, lines #D3DBD8, accent deep harbour green #0F5C56. Water #2F7F8C. Status: safe #2E7D4F, watch #B26A00, act #B3261E. Dark mode available.
- Fonts: "IBM Plex Sans" for text and "IBM Plex Mono" for amounts, ratios and IDs. Tabular numbers everywhere.
- WCAG 2.2 AA in both modes. Colour is never the only signal: every status has a word. 48px minimum tap targets on phone.
- Dense, clear tables. No gradient hero, no row of identical cards with icons, no emoji.
- Tone: short and factual. Good: "Uncovered: €96,000. The reserve covers 11% of the exposure." Bad: "Warning! This merchant is extremely dangerous!"
 
NAVIGATION
- Desktop sidebar, phone bottom bar: Exposure, Merchants, Disputes, Decisions, Drill. Under More: Dispute monitor, Score model, SQL library, Audit log, Settings, About.
 
PRIVACY
- Owner can export all data (JSON and CSV). A plain-language note says the app is for synthetic data and that real customer or card data must not be entered. No analytics or third-party trackers.
 
OUT OF SCOPE FOR NOW
Machine learning, real card data, real scheme files, merchant onboarding, AML alerts and rule backtesting (KYC Desk does those), complaint handling (Redress does that), merchant loans, consumer lending, scam refunds, email sending, payments, push notifications.
 
ACCEPTANCE TESTS (write them as automated tests and tell me the results)
1. Fjord Getaways: €4,000 × 60% × 45 days = €108,000 exposure; reserve €12,000; uncovered €96,000; at PD 10%, expected loss €9,600.
2. Fjord Getaways, band D: target reserve €54,000 on current data. The 11-day-old draft gives €43,200, and the server refuses to submit it.
3. A user cannot approve their own proposal, even by calling the database directly.
4. A signed-out visitor cannot write any row or read any row outside the demo workspace.
5. An email that is not on the allowlist cannot create an account.
6. No role can update or delete an audit event.
7. A merchant with 40 events and a 2% ratio is not "over Visa's limit", but does trigger Northwind's own warning.
 
When you finish, report: files created, tables and migrations, RLS policies, test results, the database region, the redirect URLs to add to the auth allowlist, and every manual step I must do (for example, setting the OWNER_EMAIL secret).

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/27bb98d9-c8c6-4968-a789-d82b9c9f602b).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
