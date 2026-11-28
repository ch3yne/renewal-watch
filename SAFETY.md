# Safety and test scope

- No email, payment, browsing, shell-command, credential, URL-fetching or deployment tools. Never execute extracted text. The only business write is to the operator-selected local SQLite database; the trace is local too.
- Bounded plain-text input. Reject links as actions, require evidence in the input, and route ambiguous cases to review. A format-conforming forged notice can still create a local forecast or review, and source metadata is not cryptographically authenticated.
- One worker at a time. A bounded wait retries once. On Ctrl+C or SIGTERM stop taking inputs, abort and terminate the active worker, and check cancellation before database write and again before commit. No pending rows from a cancelled call; already committed transactions are not rolled back. A thread running a synchronous SQLite commit cannot process a new JS signal event mid-commit.
- The audit trail has a timestamp, tool, run ID, hashed fixture identity, decision and structured result, not hidden model reasoning or credentials. The local ledger can retain the selected source snippet; only synthetic inputs are in scope.
- Local regression tests use fresh sandbox databases, including an injection-like instruction in the primary fixture. These fixtures are not the organizer’s Trap Pack. If official results are unavailable, the submission must say so explicitly.
