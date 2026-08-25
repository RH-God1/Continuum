# Ground-Truth Statement — R2.1 §3 W0, re-executed 2026-08-26

> status: CURRENT · session: Claude Code `4c376b40…` · executed 2026-08-25T18:05–18:40Z UTC (2026-08-26 02:05–02:40 Asia/Taipei)
> authority: `docs/EXECUTION_PLAN_R2.1.md` (constraints) · repository facts (E1) · Moon rulings (a)–(d) of 2026-08-26 (`DECISIONS.md` D-001…D-004)
> evidence rule: every status below names the command that was **executed** in this session; "read" is never "run" (E2). Run-B references point at the landing gate run recorded in §2 (PASS 1118).
> independent_review: not_performed (same executing subject; Invariant 42)

## 1. Repository access and environment (the blocker that stopped the previous session)

| check | executed | result |
|---|---|---|
| raw filesystem read under `~/Documents/ChatGPT/香港黑马` | `pwd && ls -la`, `cat AGENTS.md README.md …` | OK — every read succeeded; the previous session's `EPERM` (macOS TCC on Documents) is **resolved** |
| git | `git status` (exit 0, clean), `git worktree list`, `git reflog -12`, `git tag` | canonical `b17d92e` on `continuum/creative-continuity-rc1`; linked worktree `../continuum-dev` on `continuum/rc1-dev` at `b17d92e`, clean; `main` `4bf0dd4` untouched; no remote; `rc1` = `b17d92e` (lightweight) |
| Broker channel (ADR-007 MCP) | `keychain_api_status`, `balance`, `usage` | three HTTP 200 (§3) |
| live API (read-only) | `lsof -iTCP:8787`, `ps -p 83247`, `curl /api/status` | §9 |
| memory dir | `ls ~/.claude/projects/…/memory` | empty at session start — this session is the first with persistent notes |

## 2. One authoritative test command, one explained count

**Command:** `corepack pnpm verify` in the canonical checkout, preceded at any new HEAD by
`corepack pnpm desktop:build` (LIMITATIONS #172; DECISIONS D-007). **Count:** the root-gate total in
generated `docs/STATUS.md` = root tests + 15 package suites, every number parsed from the run.

| run | where / HEAD | command | result | log SHA-256 |
|---|---|---|---|---|
| run1 (fresh W0 evidence) | canonical @ `b17d92e`, 0 dirty records | `corepack pnpm verify` | **FAIL** — identity leg: build evidence names `4bf0dd4a7125`, HEAD `b17d92e6b3ba` (F2); root gate: `file_registry_projection_stale` at step `generate-file-registry --check` (F1). Fingerprint `94f42d7d…cbe8` (clean tree) | `bf9f936391962f9a7e7831db935b524e4b2596f6d9b8b05fffec42ca5891dad2` |
| registry check, both trees | canonical + `../continuum-dev` @ `b17d92e` | `node scripts/generate-file-registry.ts --check` | both exit 1 `file_registry_projection_stale` (expectedEntries 437); the two JSON files are byte-identical | — |
| dry run (H1) | `../continuum-dev` @ `b17d92e`, port 8791, data `.agent-tmp/RC1-W3.6` | `node scripts/creator-demo-dry-run.ts` | `creator_dry_run_passed`, **21/21 beats**, zero spend, simulated transport (E4 labeled), exit 0 | `9e421215e085722cdcf21a1b242034c1f9a7636063b4f7000e8ae6d23f5a138a` |
| run B (landing gate) | canonical @ `b17d92e` + this commit staged (dirty by design: STATUS landing semantics) | `corepack pnpm status:generate` | PASS — root 168 + packages 950 = **1118**, failed 0 / skipped 0 / todo 0; `docs/STATUS.md` regenerated (`generated_at 2026-08-25T18:30:12.180Z`, `git: b17d92e (dirty working tree)`, 442 formal paths); the canonical gate rebuilt desktop build evidence (`desktopBuildEvidence: executed`: `ContinuumBuildIdentity.json` now names `b17d92e`, disposition dirty). The generator parses the gate transcript in memory and does not persist it; durable evidence = the generated STATUS projection + this summary log | `ca034e537a1956df62937b71a2b515be267d42df3446ce850e53f10050f42d9e` |
| run C0 (pre-commit) | canonical @ `b17d92e`, 16 dirty records (this commit staged + regenerated STATUS) | `corepack pnpm verify` | **PASS** — fingerprint leg reported `records: 16, clean: false`; identity leg PASS (build evidence now bound to `b17d92e`); root gate `check_passed`, `desktopBuildEvidence: executed` | `bf7dddf2723be7ac2989f60606f3f95ac91f7b0d5b69eb3e42aa572da5fbf451` |
| run C (post-commit) | canonical @ this commit, clean | `corepack pnpm desktop:build && corepack pnpm verify` | recorded in the session report — a run cannot be inside the commit it verifies | — |

**Prior-session claim corrected (D-006):** the handoff's "`pnpm verify` PASS, 1118" (log `c1fa985a…`)
was executed in `../continuum-dev` at `62dfbfe`; `b17d92e` was never gate-verified.

## 3. Broker ACL currency and balance (read-only; numbers only)

| item | value | requestId |
|---|---|---|
| `channel.status` | ok · `keychainAccessed: true` · `keyExposed: false` · policy `compiled_provider_operations`, `autonomousEffect: read_only`; provider `minds` available, 8 compiled operations (6 GET read-only, `conversation.create` state-changing, `message.send` metered) | `scr_8ff8c023…` |
| `balance` (mindId `e1b5463e-f36b-1410-8466-00039ce7df11`) | HTTP 200 · swarm **1184.37683737** · credits 0.03710004372191657 · creditsMinted 57.01672133 · creditsStaged 1127.36011604 · num 964 | `scr_0636b1c4…` |
| `usage` (daily buckets 08-03…08-25) | HTTP 200 · 08-25 bucket 14.0166; 08-16…08-24 buckets 3.75–5.85 per day with no Continuum session activity | `scr_cae24c55…` |
| Δ vs 2026-08-25T05:05Z read | swarm −19.96 (1204.3346 → 1184.3768); credits −101.00 (101.0371 → 0.0371). Zero Continuum-initiated paid calls in either session (read lane only). **Unattributed — Moon's platform accounting (B-008).** | — |
| stop condition (old W0 §3: ACL fails or balance zero) | **not triggered** | — |

`aclCurrent: true` @ 2026-08-25T18:1xZ. No macOS/Keychain prompt appeared.

## 4. H-verdicts (R2.1 §3), each with executed evidence

| H | hypothesis | verdict | executed evidence |
|---|---|---|---|
| H1 | the full loop has never executed end to end | **FALSE at dev level; TRUE for the live creation variant** | dry run today: 21/21 beats over the real HTTP surface, real SQLite authority, in-process Runner, simulated transport — seed → airlock → confirm-time prepare → confirm → settle → **autonomous X-card flip (AFU beat 1)** → correction → full stop → restart → **card still ready, correction present (AFU beat 2)** → confirm → settle → result via resolver + egress receipt ("exactly 6 memories") → credits data. Live: `creation.continue_work` has never settled on the paid channel (LIMITATIONS #169); live `/api/status` shows `simulationCount 2`, `outcomeObservationCount 1`, `trustLensExplanationCount 2`, `colophonLineageEventCount 0` — the 2026-08-15 delivery was `probe.native_recall`, not the creator loop (ruling (d)) |
| H2 | untracked files of unknown disposition exist | **FALSE** | `git status --porcelain --untracked-files=all` → 0 untracked in both checkouts; 2,744 ignored entries classified in §7; `request.json` externalized with verified SHA (EV-REQUEST-JSON-20260815); nothing deleted |
| H3 | test commands report competing counts | **TRUE at `b17d92e` in a sharper form** — the docs claimed PASS 1118 while the authoritative command FAILED in canonical (F1/F2) | run1 vs `docs/STATUS.md`/`HANDOFF_REPORT.md`; repaired: one command (§2), one count **1118** (run B) |
| H4 | time-dependent behavior is uncontrollable in test | **FALSE at unit/integration level; no clock-fired firing exists at all** | injected `clock: () => …` in `packages/controller/test/minds-task-runner.test.ts:504–1093`, `minds-task-expired-dispatch.test.ts:443–449`, coordinator/recovery/attention tests (grep list executed). Runtime: task readiness is **passive derivation** (`packages/controller/src/creator-cards.ts`, "a DERIVED view, never storage"); there is no scheduler, poll loop, or due-time — W4 (iii) "clock-fired prepare" is **not implemented** and will need a poll loop over the task projection with an injected clock (R2.1 W4 guidance) |
| H5 | no fallback path exists | **PARTIALLY FALSE** | labeled deterministic stub engine (`StubContinuationProvider` → Offline Simulation Lab) + dry run PASS today; tag `rc1` exists **but points at an unverified revision** (F1) — the "fallback tag only points at a re-verified revision" property is violated at `b17d92e`; candidate fallback = this commit after run C (B-002, Moon re-points) |
| H6 | documented behaviors exist that no test would catch silently breaking | **TRUE, bounded** | enumerated disclosures LIMITATIONS #158–#172; F1 is a live instance (the documented "projection refreshed" procedure broke silently at commit time; the gate catches it only when run). No full census performed (guidance: hours, not days) |

## 5. The R2.1 §3 specific questions

**AFU / durable-task contract — EXISTS (Schema v14 + in-process Runner).**
Tables `minds_task_preparations` (immutable confirmed Preparation), `minds_task_control_events`
(append-only), `minds_task_notification_events` (terminal outbox), `minds_operational_results`;
`action_events`/`action_state` with `effectKey` (one open action per key — Invariants 27/34).
**Claim mechanism exists:** `MindsTaskRunner` (`packages/controller/src/minds-task-runner.ts`) runs
inside the single API process (= the single-active-worker boundary; `apps/worker` is a separate
attention scanner that never sends); `claimNextMindsTask()` → `dispatch_allowed | recover_only | none`;
`beginConfirmedMindsTaskAttempt` is a CAS that writes STARTED **before** the POST and answers
`committed | already_committed`; `attemptNumber = 1` only; lapsed send window → `dispatch_expired`
with zero sends (`minds-task-expired-dispatch.test.ts`). Identity separation R2.1 asks for maps
onto existing fields: `effectKey` ≈ `effectId` (derivable before the send: it is the confirmed
action), STARTED attempt ≈ `attemptId`; dedup is by `effectKey`. The AFU *beat* (card flip) is
pure derivation over authority (`deriveCreatorCards`, provenance `advancedBy`), idempotent,
restart-proof — verified by today's dry run. **Absent:** any clock-fired firing (see H4).

**Minds adapter — real state.** `packages/minds-adapter`: Broker lane (`broker-client.ts`) and
direct HTTP transport (`http-client.ts`). Send path: `sendMessage` (broker-client.ts:278). Observe
path: `waitForReply` (broker-client.ts:311) = history polling every 2 s against a **pre-send
watermark** (`fingerprint > latest`, lines 260–266), accepting only rows after it; the direct
transport also carries an SSE leg with its own deadline (http-client.ts header) before polling.
Production single sender = the Runner, enforced by the static call-graph gate
`tests/minds-single-sender.test.ts`. Broker: six GETs on the read lane; `conversation.create` /
`message.send` only on the effect lane with a short-lived, parameter-digest-bound ticket issued
after persistent STARTED; keys never leave the Broker process. Live currency: today's three 200s (§3).

**Retry authority — single owner per boundary; reconciliation exists.** Transport owns only
read-only retries: one connection-level retry for idempotent GETs (`GET_CONNECTION_RETRY_DELAY_MS`),
bad-gateway delays for GETs, and wait-poll retries within the reply deadline for status 0/429/502/
503/504 (`isRetryableWaitPollFailure`); **POST is never retried at any layer**. The Runner owns the
single send; `MindsTaskRecovery` (`minds-task-recovery.ts`) owns GET-only reconciliation with
`recoveryCycleOrdinal` derived from durable reconciling events (not memory); `completion_unknown`
is first-class and keeps the effectKey occupied (Invariants 26/34); `check-once` is the only bounded
continuation after the 24 h horizon. Result reconciliation logic exists: per-variant atomic
finalizers, `tests/settle-unknown-explanation.test.ts`, and the fake-Broker crash matrix
`pnpm smoke:minds-task`.

## 6. Component inventory — status backed by what was executed today

| component | where | executed evidence (this session) | state |
|---|---|---|---|
| append-only log | `packages/storage-sqlite` (memory events + registered authority journals, Journal Anchor v5) | run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here); live `/api/status`: `authorityIntegrity: verified`, `journalTailAnchor: verified`, coverage `all_authority_journals`, 0 issues | INTEGRATED · live OPERABLE |
| proposal envelope | `packages/contracts` (63 `protocol: z.literal(…)` versioned schemas, e.g. `continuum.memory.v1`) | run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) — the event-schema version field R2.1 W1 asks for already exists | UNIT_VERIFIED |
| policy gate | `packages/controller/src/proposal-gate.ts` (compile → decide → execute, three bound digests) | run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here); dry-run `airlock_confirm` beats | INTEGRATED |
| taint | recomputed at execute (Invariant 8) | run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) | UNIT_VERIFIED |
| cursor / CAS | `authorityHead` drift refusal (`AUTHORITY_HEAD_CHANGED`), STARTED CAS | run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) | UNIT_VERIFIED |
| binding | `minds_principal_bindings` (v5), `workspace_operator_bindings` (v13) | live status: 1 principal binding, 1 operator binding (`wob_8afaf6da…`, bound 2026-08-11) | live OPERABLE |
| Airlock (memory admission + egress airlock) | `packages/colophon` Capsule airlock; creator egress airlock (candidates → confirm-time prepare → exact confirm) | dry-run `airlock_candidates` / `airlock_prepare` (manifest + payload SHA) / `airlock_confirm`; run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) | INTEGRATED |
| context assembler | `packages/controller/src/creation-context-template.ts` (template v1, rendered output hashed into the manifest) | dry-run `airlock_prepare` manifest `sha256:c85dffd0…` | INTEGRATED |
| durable tasks / AFU | v14 tables, Runner/Recovery, `creator-cards.ts` | dry-run AFU beats ×2 + `correction_in_confirm_time_prepare`; run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) | INTEGRATED |
| result view | `apps/web/index.html` + actionId resolver | dry-run `result_via_resolver`, `egress_receipt` ("exactly 6 memories"); run B `tests/web-accessibility.test.ts` (run B PASS) | LOCAL_OPERABLE |
| Colophon | `colophon_lineage_events` (v10), credits view | dry-run `credits_data`; live: 0 lineage events (nothing live has been created yet); run B PASS (1118 total; suite-level counts in `docs/STATUS.md` — 166 storage-sqlite, 286 controller, 107 minds-adapter, 69 api per the RC1 targeted-suite receipts; other suites not attributed here) | INTEGRATED (dev) |
| Broker | `apps/secret-broker` native | §3 three 200s; `secret-broker:verify` **not** run today | live OPERABLE (ACL current) |
| live API / launcher | `apps/api`, `apps/desktop` | §9 | pre-RC bits running |

## 7. Untracked / ignored dispositions (delete nothing)

Untracked: **none** (both checkouts). Ignored (2,744 entries), classified — none deleted, none registered:

| group | count | disposition |
|---|---|---|
| `node_modules/**`, `.pnpm-store/` | ≈1,908 | package-manager output; rebuild from lockfile |
| `**/dist/**` (apps + packages) | ≈680 | build output; regenerated by the gate |
| `.agent-tmp/**` (25 historical task dirs, incl. adversarial-review SQLite fixtures and seal bundles) | ≈130 | task-temporary, regenerable; retained (protocol 23.3: cleanup only with confirmation) |
| `data/live/continuum.sqlite`, `data/live/live-identity.json` | 2 | **live authority + non-secret identity** — never edited, copied, or opened for write by this session |
| `apps/desktop/dist/**` | 4 | stale build evidence bound to `4bf0dd4` (F2) — regenerated by `desktop:build` at the new HEAD |

## 8. Findings and repairs

- **F1 — registry projection stale at `b17d92e` (both trees).** Cause: `docs/project-map/file-registry.json` was generated while `docs/HANDOFF_REPORT.md` was untracked (`inventorySource: non-ignored-worktree`); once committed the projection no longer matched. Repair: regenerate after `git add` (this commit); procedure recorded (B-005). No check weakened.
- **F2 — canonical build evidence stale.** `apps/desktop/dist/…/ContinuumBuildIdentity.json` is from 2026-08-16 (`4bf0dd4`, dirty tree). `verify` reads it before the gate, so canonical `verify` fails at any HEAD until `desktop:build` runs. Documented as LIMITATIONS #172; sequence fixed in D-007.
- **F3 — the fallback tag.** `rc1` was re-pointed to `b17d92e` after the report commit without re-verification (LIMITATIONS #171). Not moved by this session; Moon decides (B-002).
- **F4 — balance deltas** (§3) unattributed; canary budget input for Moon (B-008).
- **F5 — R2.1 exists only as chat text.** Repository copy created (`docs/EXECUTION_PLAN_R2.1.md`, hash-verifiable; one ADR-004 redaction of the severed predecessor name, D-010 — `verify:boundary` rejected the byte-exact body) so E1 has a file to point at.

## 9. Live instance (read-only observation) and the restart preconditions (W4.4 — APPROVED, not executed)

PID **83247** (`continuum-desktop-3827445d-…`), elapsed 10 d 09 h at observation, parent 1, listening
127.0.0.1:8787, executing `/usr/local/bin/node` (x86_64 under Rosetta) with canonical
`apps/api/dist/src/main.js` per the launcher's `API_MAIN` — i.e. **pre-RC bits** (its `/api/status`
carries no build/runtime identity block; the W4.1 identity view exists only in RC bits).
`/api/status`: `ready`, `READ_WRITE`, `eventCount 5`, `actionEventCount 18`, `gateReceiptCount 9`,
`mindsAuditCount 12`, `simulationCount 2`, `issueCount 0`, `pushBudget 7`, integrity + anchor verified.
Installed launcher `~/Desktop/Continuum.app`: `PAYLOAD_MATCHES_CURRENT_BUILD` (payload identical to the
stale build evidence; installed record `sourceCommit 12e4002`, provenance staleness is not a defect).

Restart checklist (from the superseded order's W4.4, still the correct procedure; **needs Moon's go**):
1. read-only: confirm no `started`/`completion_unknown`/`reconciling` action is open (canary runbook §4 query pattern, `mode=ro`);
2. `shasum -a 256` of `data/live/continuum.sqlite` and the external Anchor + UTC time (hash point);
3. ensure `apps/api/dist` is RC bits (built by run B/C at this commit) and build evidence names HEAD;
4. stop: `CONTINUUM_LAUNCHER_ACTION=stop` via the installed launcher, or `kill -TERM 83247` (graceful SIGTERM path);
5. start via the installed launcher (`open ~/Desktop/Continuum.app`) — it validates identity, refuses foreign processes on 8787;
6. `/api/status` shows build + runtime identity bound to this HEAD; re-hash DB/Anchor: unchanged; `pnpm journal-anchor:verify` optional read-only.
Zero paid calls are involved; the canary that follows is Moon-initiated (D-004).

## 10. Not executed / residual

- No paid Minds call, no `prepare`/`confirm`, no Broker effect-lane use, no live DB/Anchor write, no restart, no push, no tag move.
- `secret-broker:verify`, `journal-anchor:verify` (live pair), `recovery:verify` not run today (not required by W0; live pair integrity taken from `/api/status`).
- W4 (iii) clock-fired prepare: not designed or implemented here — next workstream after Moon's restart/canary sequence.
- Independent review: not performed.

## 11. Ledger reconciliation — first pass (R3 §3; executed 2026-08-25T18:40–18:55Z, read-only)

**Method.** Causal side = every Continuum-initiated Minds invocation found in *any* Continuum authority
file on this machine: the live pair (via `GET /api/workspaces/…/minds-tasks?view=all`, 2 durable tasks +
4 legacy interactions = 12 audits, matching `/api/status`), the archived v12 live DB (pre-08-11 cutover),
and the scratch DBs under `.agent-tmp/` (`sqlite3 … mode=ro&immutable=1`, `mind_audit_events` by
`created_at` day/phase/task). Metered side = the Broker read-only `usage` daily buckets (UTC) and the
three `balance` reads. Dev dry-run DBs use the simulated transport: audits exist, **zero real sends**
(E4). A STARTED audit = at most one send (Invariant 24; STARTED-before-POST). No causal ledger with
`TEST` / `OUT_OF_PIPELINE_PROBE` markers exists yet (D-011 iii) — this table *is* the reconstruction.

| UTC day | metered usage | Continuum-initiated invocations (source) | attestation |
|---|---|---|---|
| 08-03 / 08-04 / 08-05 | 27.76 / 83.28 / 73.42 | none — Continuum's first live call was 08-06 | **not caused by Continuum** |
| 08-06 | 19.79 | archived v12 live DB: capture ×4 STARTED (1 COMPLETED, 3 FAILED), conversation ×1, creation ×1 → ≤ 6 sends | partially causal (first live closed loop, owner-authorized) |
| 08-07 | 2.90 | archived v12: conversation ×1 (grounded recall; README records "≈2.90 Cognition") | **causal, exact match** |
| 08-08 / 08-10 | 9.11 / 7.11 | none in any authority file (08-08 Trust Lens work was keyless / prepare-only) | not caused by Continuum |
| 08-11 | 8.66 | live legacy: explanation ×4 STARTED (2 COMPLETED, 2 FAILED); the `MINDS-FULL-LANDING` repro DB carries the same 2 FAILED rows (copy, not extra sends) | causal (≤ 4 sends) |
| 08-12 | **52.97** | scratch DBs only: `MINDS-EVALUATION` capture ×1, conversation ×1, explanation ×1 (all `COMPLETION_UNKNOWN`); `FULL-EXPERIENCE` creation ×1 (`COMPLETION_UNKNOWN`), explanation ×1 (COMPLETED) → 5 sends, 4 with unknown completion | partially causal; the `COMPLETION_UNKNOWN` corollary applies (cognition may have been consumed without a recorded result) |
| 08-13 | 7.30 | none | not caused by Continuum |
| 08-14 | 6.57 | live durable `acn_f0dfa47d` `probe.native_recall` — confirmed, **zero sends**, `dispatch_expired` | **not caused by Continuum** (attested by the zero-send terminal state) |
| 08-15 | 7.63 | live durable `acn_824bdda4` `probe.native_recall` — **one send** at 07:4x, COMPLETED 07:50:58Z via `history_recovery`; `cognitionBalanceBefore` 1248.0087 | causal (1 send) |
| 08-16 … 08-24 | 4.76, 4.46, 5.85, 5.25, 3.87, 3.75, 4.81, 3.80, 3.91 (Σ 40.46) | none anywhere (no live session; RC1 sessions used the simulated transport) | **not caused by Continuum** — a ≈4–6/day platform-side baseline |
| 08-25 | 14.02 (at read time) | none — both sessions used the Broker read lane only (`channel.status`, `balance` ×3, `usage` ×2 total) | **not caused by Continuum** |

**Balance points (metered ledger, swarm):** 1248.0087 (08-15T07:50, before the one send) → 1204.3346
(08-25T05:05) → 1184.3768 (08-25T18:1x). The 08-15→08-25 drop of 43.67 is consistent with the daily
buckets (08-15 remainder + 40.46 + part of 08-25); the intra-day 08-25 drop of 19.96 is consistent with
the 14.02 bucket plus the UTC-day boundary. **Credits** 101.0371 → 0.0371 (−101.00) has no counterpart
in the usage buckets; the same read shows `creditsStaged 1127.36` / `creditsMinted 57.02` — this looks
like an account-side conversion or staging event, which Continuum cannot see. **Attestation:** Continuum
initiated zero invocations after 2026-08-15T07:5xZ; every metered delta since then is non-causal.
Attribution of the credits movement and of the 08-25 usage is Moon's account-side action (R3 §11 item 5).

**Residual:** the 08-12 scratch-DB sends are real Continuum-initiated invocations that never entered the
live authority — the causal ledger R3 §3 defines must fold *every* authority file or, going forward, every
invocation must land in the live-lane ledger with its marker (live-lane work). Two-sends-per-interaction
cannot be excluded for the 08-06 FAILED captures from audits alone (pre-Invariant-24 code), only from the
2026-08-06 session records.

## 12. R3 §4 re-verification (2026-08-25T18:4xZ, read-only, at HEAD `16ab7df` before the R3 landing commit)

| R3 §4 statement | observed | delta |
|---|---|---|
| `main` = `4bf0dd4`, no push | `main 4bf0dd4`, no remote | none |
| RC branch = `16ab7df`, clean, verify PASS at HEAD | `16ab7df`, 0 dirty records before this landing; run C `verify_passed` (log `7cdaf49c…`) | none |
| worktree fast-forwarded | `continuum/rc1-dev 16ab7df` | none |
| live API PID 83247 on 8787, pre-RC bits | listening, elapsed 10 d 10 h, `/api/status` ready / READ_WRITE / integrity + anchor verified / 0 issues | none |
| tag `rc1` = `b17d92e` deprecated; `rc2` @ `16ab7df` | `rc1 b17d92e` untouched; **`rc2` did not exist → created at `16ab7df`** (lightweight; P8 satisfied by run C) | executed per §4/§11-2, awaiting Moon's confirm |
| `docs/JAM-RULES.md` | file was at the repository root → **relocated with `git mv`**, content unchanged | path delta resolved (D-011) |
| `docs/EXECUTION_PLAN_R2.1.md` (+A1/A2) | only A1 exists; **no A2 was ever committed** | factual delta (D-011 i) |
| causal-ledger entries since 08-25: zero | confirmed (§11) | none |
| root gate: one command, 1118 | run B/C 1118 | none |

## 13. Delta after W4 (2026-08-26, append-only correction to §4 H4 and §5)

- **H4 update:** a clock-fired autonomous path now exists — not a scheduler: a poll over the derived
  card projection consulting an injected clock (`createContinuumApiServer({ now })`), firing the
  human's standing authorization (`action.request` for `creation.followup.prepare`) at
  `dueAt = dependency.settledAt + graceMs` by the follow-up preparer service under a delegation grant.
  Executed evidence: `packages/controller/test/followup-prepare.test.ts` (fake clock: no fire at
  +30 s, one fire at +61 s), scene-2 dry run 22/22 beats (`docs/TEST_REPORT.md`).
- **§5 AFU/durable-task contract update:** the fire uses the action plane's existing claim and
  settlement semantics (STARTED-before-effect, independent read-back, effectKey uniqueness); the
  cost-incurring step is unchanged (human `POST /minds-tasks/confirm`). Refusal = gate re-derivation
  at fire time (`rejected_forbidden`), retried only after grants/constraints change; 3 adapter
  failures → quarantined `failed`. Single API process = single active worker (LIMITATIONS #174).
- **Policy surface change flagged for Moon:** effect domain `preparation` + Invariant 80 (D-013).

