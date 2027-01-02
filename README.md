# Floodmark Risk Desk

A merchant-risk desk for a payments company. It answers one question:

> If a merchant collapsed or was flooded with chargebacks today, how much would we lose, and what should we do about it?

**[Open the app](https://floodmark.samybosvy.com)** (the demo needs no account) · **[Case study](https://floodmark.samybosvy.com/about)**

[![Watch the one-minute demo](public/floodmark-demo.jpg)](public/floodmark-demo.mp4)

*One-minute demo, no sound. Click the picture to play it.*

Portfolio project by Samy Bosvy. All data is synthetic: Northwind Payments, its 150 merchants and its staff are fictional. The app is not connected to Visa, Mastercard, any bank or any acquirer, and it never moves money.

## The case that runs through it

Fjord Getaways sells trips online and takes payment weeks before anyone travels.

| | |
|---|---|
| Average online sales | €4,000 a day |
| Delivered later | 60% of sales, 45 days ahead on average |
| **Exposure** | 4,000 × 60% × 45 = **€108,000** |
| Reserve held | €12,000 |
| **Uncovered** | **€96,000** |
| Expected loss | 10% assumed chance of failure = €9,600 |

An analyst's draft asks for a €43,200 reserve. It rests on data that is 11 days old, so the desk refuses it, says why, and offers today's figure: €54,000.

## What it does

- **Exposure:** the money at risk for each merchant, and how much of it the reserve covers
- **Insolvency drill:** a merchant fails today; see what each earlier decision would have prevented
- **Reserve and limit calculator:** before and after, with the date the reserve is really full
- **Dispute desk:** Visa and Mastercard reason codes, evidence checklists and time limits
- **Credit reviews, scam alerts and account closures**, each with two people involved

<details>
<summary><b>Full feature list</b> (21 features)</summary>

- **Exposure:** the money at risk for each merchant, and how much of it the reserve covers.
- **Insolvency drill:** a merchant fails today, stops delivering, is hit by card testing or has a holiday spike. The drill shows what each earlier decision would have prevented. You can also set your own scenario, compare two side by side, and share the result as an image, a PDF or a link.
- **Reserve and limit calculator:** before and after for a fixed reserve, a rolling reserve, a payout delay or a sales limit, with the date the reserve is really full.
- **Merchants list:** ready-made and personal views, sorting on any figure, CSV export, and two merchants side by side.
- **Notes and tasks:** on each merchant and in one list, with an owner and a due date. They are entries in the audit log, so they stay on record.
- **Credit reviews:** what a merchant's own accounts say about its ability to pay customers back, the reserve that follows, a decision by a Risk Lead or a committee depending on size, and a one-page committee memo.
- **Visa and Mastercard programmes:** Northwind's own ratio in each scheme's eyes, the merchants that push it up, what is left out, Mastercard's fines month by month, and the rules with their date and source.
- **Deliveries:** money paid for orders not delivered yet, by delivery date, against the reserve. Three triggers prepare a reserve raise with its amount and reason; a person sends it and a second one approves.
- **Scam alerts:** the queue behind Mastercard's rule 7.2.1: 72 hours to start an investigation, five questions, a second person, then the block. A collapse in card approvals is found in the figures.
- **Card-testing attack:** three made-up attacks played against four limits, with what gets through, what the thief finds and how many real customers each limit turns away.
- **Improvement plans:** for a merchant whose disputes run over the line: why customers dispute, the fixes with dates, a falling target for each month, and a check of every month as the card schemes count it. Two missed months in a row point to a reserve or a closure, three clean ones end the plan.
- **Account closures:** notice, letters in English and French, the MATCH report, and a reserve that goes back as deliveries and dispute periods end. Closed merchants stay visible on the exposure page until their customers can no longer dispute.
- **Quality checks:** each finished month a fixed sample of finished disputes is marked on five weighted points. Some are marked by two reviewers without seeing each other's marks, and a lead settles the difference.
- **Refund early or fight:** what refunding disputes before they are filed (RDR, CDRN, Ethoca) costs, and what it does to the Visa and Mastercard ratios.
- **Compelling Evidence 3.0:** a line-by-line check of two earlier payments against Visa's rule for card-absent fraud.
- **Review calendar:** the next review of each merchant by band, brought forward by a sales jump, a refund spike or longer delivery.
- **Dispute monitor:** Visa and Mastercard ratios against the scheme limits, plus Northwind's own earlier warnings.
- **Dispute desk:** a searchable queue with an evidence checklist per reason, and advice that weighs what a reply brings back against what it costs. Small losses can be proposed and approved together. Each dispute carries its Visa or Mastercard reason code and follows that scheme's stages and time limits, from first reply to arbitration.
- **Decisions:** one person proposes, another approves. Every step and every refusal is logged.
- **Score model:** eight factors in a readable points table, not machine learning.
- **SQL library:** five read-only queries, each with its question and its live result.

</details>

The interface is in English and French, and is designed for a laptop or desktop screen. A public demo needs no account. Visitors can play each role, propose and approve; their changes stay in the browser tab and never reach the database. A three-step tour shows each role around, and Ctrl K searches the whole desk.

## How it works

```mermaid
flowchart TD
    A[Sales, refunds, disputes<br/>and deliveries] --> B[Exposure: what we would lose today]
    B --> C[Analyst proposes a reserve,<br/>delay, limit or closure]
    AI[AI draft memo<br/>every figure checked against its source] -.->|text only| C
    C --> D{Is the data 7 days old or less?}
    D -->|No| X[Refused, with the reason<br/>and today's figure]
    D -->|Yes| E{A different person approves}
    E -->|Refused| L
    E -->|Approved| F[Decision recorded]
    F & X --> L[(Append-only audit log)]
```

In words: the desk works out what could be lost, one person proposes a measure, stale data is refused, a second person approves, and every step and refusal is logged.

## Controls

| Rule | Where it is enforced |
|---|---|
| The person who proposes cannot approve | Server and database |
| No proposal on data older than 7 days | The same check on screen and on the server |
| A decision about a sole trader needs a reason written by a person | Screen and server |
| The audit log cannot be edited or deleted | Database, for every role |
| Access is by invitation only | Database rules on every table |
| Demo visitors can only read the demo workspace | Database rules |

**AI drafts text only.** It never sets a score, a reserve or a decision. Every sentence must cite its source, and each amount, percentage and delivery time is compared with what that source held when the draft was written. A true citation next to a wrong figure is refused. A memo is locked once its decision is submitted.

## Testing

319 automated tests (Vitest) cover the risk formulas, the decision rules, the seed data and the screens. Another 41 need a local PostgreSQL database and are skipped without one.

## How I built this

I chose the problem, the controls and which features went in. I built it with [Lovable](https://lovable.dev), an AI app builder, so some commits show Lovable's bot as the author. The engineering rules every change has to follow are in [`AGENTS.md`](AGENTS.md).

## Under the hood

TypeScript, React 19 and TanStack Start, with PostgreSQL (row-level security) hosted in the EU on Lovable Cloud.

| Path | What is there |
|---|---|
| `src/lib/risk` | Every formula and decision rule, as pure functions with tests. Screens and server share them. |
| `src/lib/desk` | Data loading, server actions, AI drafting, the SQL library |
| `src/routes` | One file per screen |
| `src/i18n` | All interface text, English and French |
| `db`, `drizzle/migrations` | Schema, access rules and functions |
| `scripts/seed` | The synthetic data generator, with a fixed seed |

```bash
bun install
bun run test     # formulas, seed data and screens
bun run dev
```

## Limits

- Scheme thresholds come from public summaries. Check them against the current scheme rules before any real use.
- Failure rates per band are assumptions, not a validated model.
- Out of scope: merchant onboarding, anti-money-laundering alerts, lending, and sending emails.

© 2026 Samy Bosvy. All rights reserved. See [LICENSE](LICENSE).
