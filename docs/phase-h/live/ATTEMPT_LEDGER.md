# Jam live attempt ledger (owner budget authority — R-H2: `LIVE_24H_CAP = 3`)

> Docs ledger only (not a runtime subsystem). Owner authorization: **at most 3 attempted sends in total, across all instances, until the submission receipt exists.** Anything that passes the final send choke point consumes one allowance; never retry on suspicion of non-delivery; a restart grants no new allowance. The in-code rolling-24-hour cap (`packages/controller/src/minds-task-safety.ts`) enforces itself per instance; **this ledger is the budget authority.** Time source for every row: state it (git time / `date -u` capture / recorder clock).

| attempt | timestamp (source) | instance (clone path · HEAD/tag) | purpose | outcome (STARTED / settled / refused / completion_unknown) | recording verdict (usable · re-take · none) | ledger author |
|---|---|---|---|---|---|---|
| #1 | — | — | Platform-B live generation (WS-8 beat 0:50–1:15, `Minds — Live` badge, shaped-by/Why) | — | — | — |
| #2 | — | — | (only after the #1 recording inspection gate) | — | — | — |
| #3 | — | — | (reserve) | — | — | — |

Remaining allowance: **3 of 3** (updated by the owner/executor after each row).
