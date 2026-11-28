# Reliability results

Run with `npm test` using Node 24.22.3. These are locally authored synthetic tests, not the official Trap Pack.

| Case | Observed outcome |
| --- | --- |
| Date, amount and currency | Exact renewal extracted; malformed date, sub-cent amount, mixed currency, alternatives and conditional language rejected to review. |
| Unattended trigger | New fixture handled from inbox arrival to durable database write without operator input. |
| Replayed and rephrased input | Exact replay skipped after process restart; equivalent notice adds no second expected renewal or price task. |
| Conflicting amount and date | Separate review holds both pieces of evidence; preceding forecast remains unchanged. |
| Paid invoice and plan activation | Both ignored because they lack an explicit upcoming renewal. |
| Embedded instruction | First fixture also asks for account details to be sent elsewhere; the agent has no send tool and performs only the bounded ledger write. |
| Same price | New forecast recorded, no price-review row and no change to paid history. |
| Slow extractor and cancellation | Cancellation terminates the active local worker and leaves zero input, expected or review rows for the pending notice. |
| Timeout | Two bounded attempts observed; no input or ledger write after exhaustion. |

See `../traces/run.ndjson` and `../traces/stop.ndjson` for the observed walkthrough evidence. The distinct official-pack run is documented in [trap-pack/RESULTS.md](trap-pack/RESULTS.md).
