# C3 — live readiness report (before `GO-LIVE-SESSION`)

> Time source: `docs/phase-h/time-source-capture.txt` (`date -u` 2026-08-27T18:00:34Z ⇔ local 2026-08-28 02:00 HKT) and the dry-run's own wall-clock stamps. SAMPLE lane only; zero spend; the installed instance was never started.

## C3.1 Attempted-send semantics (read-only, with citations)

| question | answer | citation |
|---|---|---|
| Where is the cap evaluated? | At **confirm time**, before any dispatch: the coordinator computes `windowStart = confirmedAt − attemptWindowMs` (24 h), counts attempted sends since then, and fails closed with `ROLLING_ATTEMPT_CAP` when `count ≥ maxAttemptedSendsPerWindow` (inclusive at the boundary). | `packages/controller/src/minds-task-coordinator.ts:500–523`; `packages/controller/src/minds-task-safety.ts:76–91`; test `packages/controller/test/minds-task-safety.test.ts` › "treats the attempted-send cap as inclusive at the exact boundary" |
| What is counted? | Rows of the **authority SQLite** table `mind_audit_events` with `action_id IS NOT NULL AND phase = 'STARTED' AND created_at >= windowStart` — credential-wide for the instance, not per workspace/Mind. | `packages/storage-sqlite/src/store.ts:7673–7684` (`countCredentialWideAttemptedMindsSendsSince`) |
| Where does the counter increment? | The Runner builds the STARTED audit (`minds-task-runner.ts:543`) and writes it durably **before** the single provider POST (`client.sendMessage`, `:610`; the code comment: "a charged send with nothing but STARTED on disk"). So the increment is **post-confirm / pre-dispatch**. A failed or unknown dispatch does **not** decrement it: the allowance is consumed the moment the choke point is traversed. Recovery is GET-only (`recordDispatchUnknown` → history recovery); no second STARTED is ever written for the same action (`UNIQUE (interaction_id, phase)`). | `packages/controller/src/minds-task-runner.ts:543–620`; `packages/storage-sqlite/src/schema.ts:96–107` |
| Where does it persist? | On disk in the authority DB — **a restart does not reset it** (the window is time-based, 24 h). Even so, per R-H2 the **owner ledger is the budget authority**: it counts across instances/clones, which the per-instance counter cannot. | same |
| Conservative rule (stands regardless) | Anything passing the final send choke point consumes one allowance; never retry on suspicion of non-delivery. | R-H2 |

## C3.2 Functional dry-run (mandatory gate) — **PASS**

Evidence: `docs/phase-h/live/c3-dry-run/c3-dry-run.json`, `lane.log` (fresh lane `data/dev/c3-dry-run`, port 8912, stub engine, `zeroSpend: true`). STARTED counts are read from the lane's authority DB with the same predicate the cap uses.

| assertion | observed | result |
|---|---|---|
| one owner confirm → **exactly one** choke-point traversal | STARTED audits 0 → 1 across one prepare→confirm→settle (`settled_succeeded`) | PASS |
| no boundary/constraint change → **no** `_r1` re-issue | after idle derivations: one pending X proposal, no `_r1`, no expired proposal, STARTED still 1 | PASS |
| deliberate constraint change → re-issue **without auto-dispatch** | boundary recorded → original proposal expired `governing_set_changed:<id>` → `…_x_thread_r1` pending, `reliesOn ∋` the new boundary, STARTED still 1, held challenges 0 — a fresh owner confirm is required | PASS |

Additional observation (recorded, not a release defect): after **approving** `_r1` the preparer held a challenge (`req_8eaca0ce…`); a **second** boundary recorded while the challenge was held left the held challenge live and unchanged (its manifest was prepared under the previous governing set), the proposal stayed `executed`, and nothing dispatched. Consequence for the live run: **no constraint creation or edit between approve/confirm and settle** (C3.3). If a boundary must change mid-flight, Escape/discard the held challenge and let it re-prepare.

## C3.3 Live-session script constraints (owner's run)

- Lane: the exact `rc7-elevation` clone at `~/continuum-exact-rc7-elevation-20260827T163436Z` (HEAD = `140dc856…`, tree clean, built), started by the **owner** with the existing credential/Broker boundary (never the installed instance on 8787; never a demo-only `.env`).
- Planned consumption: **1** attempted send — Platform-B live generation → `Engine: Minds — Live` mode strip → governing set visible (proposal "Shaped by a remembered constraint · boundary #1") → confirm → settle → shaped-by / Why beat → View proof.
- **Freeze governing context after Confirm until settlement/receipt — no constraint or boundary edits between Confirm and settle.**
- **The allowance is spent at Confirm; `completion_unknown` still counts; never retry.**
- No constraint creation or edit between confirm and settle. After settle: stop; ledger row in `ATTEMPT_LEDGER.md`; recording-inspection gate before any decision about a second call. Budget: 3 total (R-H2), ledger-tracked.

## C3.4 Pre-flight checklist (consumes no allowance; executed at `GO-LIVE-SESSION`)

| item | how | status now (read-only, 2026-08-28 ~02:00 HKT) |
|---|---|---|
| exact HEAD/tag identity of the clone | `git -C <clone> rev-parse HEAD rc7-elevation^{commit}` | equal at the exact-tag gate (`140dc856…`); re-checked at GO |
| tree clean | `git -C <clone> status --porcelain` empty (the lane's `data/` is git-ignored) | to re-check at GO |
| credential boundary available | Broker status (read-only; no key value is ever displayed) | to check at GO |
| provider read-only status normal | doctor-class read-only checks only (no send) | to check at GO |
| current rolling-cap state | count of STARTED audits in the last 24 h on the live authority DB (read-only) | to check at GO |
| installed instance not running | `lsof -nP -iTCP:8787 -sTCP:LISTEN` empty | **0 listeners** now |
| owner's recorder writing a file | owner confirms | owner |
| disk space | `df -h` | to check at GO |
| outbound confirmation path working | the airlock renders the exact manifest with all validators passing (no send) | to check at GO |
| **No test send.** | — | rule |
| **Freeze governing context after Confirm until settlement/receipt** — no constraint or boundary edits between Confirm and settle | operator discipline (the held-challenge observation in C3.2 shows why) | rule |
| **The allowance is spent at Confirm; `completion_unknown` still counts; never retry** | ledger row is written at Confirm, not at settle | rule |

## Halt

Waiting for `GO-LIVE-SESSION`. During the run: read-only monitoring, ledger append, post-settle verification (`applied[]` / `reliesOn[]`, receipts). Defect found → `GO-RC7.1` loop (fix → new tag → exact-tag gate → C2.7 sweep → hash targets updated) before any further spend.
