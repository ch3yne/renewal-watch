# Renewal Watch

**Agentware 2026 · Life Admin.** An unattended local agent for auditing upcoming subscription renewals. It turns a new notice into a durable, evidence-linked review item before a higher charge goes through. It never pays or sends anything.

## First run (no account, API key or payment)

Tested on Linux with **Node.js 24.22.3 / npm 11.19.1**. Use Node 24 and npm 11; Node supplies TypeScript stripping and SQLite. With the checkout as your working directory:

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm run demo -- stop
```

There are no third-party runtime dependencies. No environment variables are required. The demo runs an actual local classifier, not a stub or a cached model response. One demo run costs $0 in model/API charges. The commands print a sandbox path, actual terminal events and SQLite results. An unattended run deposits five synthetic notices into the watched inbox. The $9 → $15 renewal yields a review row with both sources and +66.7% in the run trace; the replay is skipped, a contradictory date/price opens a separate review without overwriting the forecast, and the receipt and usage invoice are ignored. The separate stop run injects a delay to demonstrate interrupting the real classifier worker, then checks for zero business writes.

For your own **synthetic** case, start `npm run watch -- ./run`; atomically rename a complete, new `.txt` notice into `./run/inbox`. Use [the sample format](fixtures/01-increase.txt). Then query with `npm run list -- ./run`. Use Ctrl+C to stop. Do not send actual invoices to this demo. The watcher assumes a trusted operator controls the directory, and treats all notice text as data. Files are limited to 16 KiB, and they are never removed by the watcher.

## What the agent does

1. Watches for newly delivered text notices and uses a small, trained **local Naive Bayes classifier** and explicit evidence rules to identify a scheduled renewal.
2. Checks an explicit date, one amount, currency and monthly interval. Reconciles with the synthetic paid ledger. If prior history is missing, opens a review rather than guessing.
3. Writes an expected charge and, where appropriate, a review item in one SQLite transaction. It never changes the paid history. Stable hashes and cycle keys prevent duplicate reviews across restarts.
4. Streams classifier attempts, cumulative model usage, estimated API cost and ledger results to the terminal and `trace.ndjson`. See [actual demo traces](traces), [architecture](AGENT.md), and [safety and test scope](SAFETY.md).

## Limits

English plain text; one synthetic seeded plan; monthly USD only. No inference from invoice dates, introductory plan duration or currency conversions. The demonstration uses explicit `Subscription`, `Cycle` and `Interval` headers. PDF, HTML, Gmail, payment interfaces, screenshots and voice are out of scope. The classifier is deliberately small and not a guarantee that plausible but forged financial statements are true: treat the inputs and outputs as sandbox evidence, not verified merchant records.

MIT-licensed. Build and evidence are for the Agentware 2026 Life Admin track.
