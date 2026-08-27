# Phase H — INTERIM OBSERVED CHECKPOINT (2026-08-28, 00:20 CST)

> Per `docs/PHASE_H_CANONICAL.md` §0.3. Every status below is at most `OBSERVED`/`PASS` with the named artifact; the H0.3 fix is committed on the release branch at `852c4df` (gate PASS 1266 tests, `verify` PASS on a clean tree) — `LANDED` becomes true for the release tree when `rc7-elevation` is tagged and passes the exact-tag gate. Terms per §0.1.

## 1. `DEADLINE_OBSERVED` and `H0_TIMEBOX`

| item | value | evidence | status |
|---|---|---|---|
| `DEADLINE_OBSERVED` | **2026-08-28T23:59:00+08:00** ("Submission Deadline: August 28, 2026, 23:59 HKT", explicit TZ on the public jam page) | `docs/elevation-20260827/F-STATE-PROBE.md` §jam-page (headless-Chrome capture earlier on 2026-08-27, text + screenshot in `docs/elevation-20260827/submission/`) | OBSERVED (public page, logged out) |
| tonight's re-observation | all three public URLs (`/detail`, `/buidl`, `/submit`) answered **"Human Verification"** to the logged-out headless browser (0 chars of page text) | `docs/phase-h/ws0/observations.json`, `jam-page.png`, `jam-buidl.png`, `jam-submit.png` | OBSERVED (blocked by the verification wall; not bypassed) |
| `H0_TIMEBOX = DEADLINE_OBSERVED − 6h` | **2026-08-28T17:59:00+08:00** (= 09:59 UTC) | computed | — |
| the actual BUIDL **form** (behind login) | NOT OBSERVED — the form requires a DoraHacks login; no credential is ever entered by the executor | — | `READY_FOR_OWNER`: Moon opens the form and reports the §3.1 fields |

`[ASSUMPTION, labelled]` the deadline used for the timebox is the public-page value; §0 says the live form wins if it conflicts — Moon's observation supersedes this row the moment it exists.

## 2. Mandatory form fields (§3.1)

| field | status |
|---|---|
| video length constraint | NOT OBSERVED on the form; public/indexed material says 1.5–2 min (§11 uses ≈1:45 target) |
| Mind ID / Mind Email fields | NOT OBSERVED (login wall) |
| track selection field | NOT OBSERVED (login wall); public page lists three tracks |
| live-demo-URL field | NOT OBSERVED — per §3.4 no hosted-deployment task exists unless the form mandates one |
| draft / final-submit / edit-after-submit semantics | NOT OBSERVED — §3.2 branch cannot be chosen yet; **no premature Final Submit** |

## 3. H0 — attempt results (all on fresh stub lanes under `data/dev/h0-attempt-N/`, zero spend, installed instance untouched)

| attempt | evidence | A | B | C | D | verdict | what it showed |
|---|---|---|---|---|---|---|---|
| 1 (unmodified rc6) | `docs/phase-h/h0/attempt-1/h0-evidence.json` | PASS | FAIL | PASS | FAIL | FAIL | the X proposal was issued in Session A *before* the constraint existed and `reliesOn[]` never carried constraint ids; approving a proposal never reached the preparer |
| 2 (`reliesOn` cites governing set + supersede/re-issue on governing change + approved proposals authorize the preparer) | `…/attempt-2/` | PASS | FAIL* | PASS | FAIL | FAIL | *the re-issued proposal cites the constraint, but the checker still demanded "issued in B"; and the preparer was **refused `FORBIDDEN`** (no DelegationGrant for the service principal — Invariant 80) |
| 3 (approval also declares a one-use, lane-scoped, 24 h DelegationGrant through the existing agency gate) | `…/attempt-3/` | PASS | FAIL† | PASS | FAIL | FAIL | †every B sub-fact true (acted-on proposal cites, Platform-B Outcome cites, next proposal cites); the verdict was a **checker defect** (wrong property path) — evidence kept as recorded |
| 4 (checker fixed; product unchanged since 3) | `…/attempt-4/h0-evidence.json`, `session-A.log`, `session-B.log`, `session-B-inputs.json` | PASS | PASS | PASS | PASS | **PASS** | Session A pid 48042 → SIGTERM exit 0, listener gone; Session B pid 48056, distinct `lastRestartAt`; 0 non-read inputs in B; acted-on proposal `…_x_thread_r1` reliesOn ∋ constraint; X Outcome `resolution.applied` ∋ constraint; newsletter proposal (created in B) reliesOn ∋ constraint |

**H0.1 reproduction of the PID-87298 class:** not reproduced. The class (D-019/D-021: installed RC-bit process gone after `listening`, no stop line; root cause ruled UNDETERMINED, no further forensics; D-024: launcher stale-`api.pid` guard) is a launcher/LaunchServices-lifecycle class of the installed instance. The dev lane survived a 15 s idle window, seeded, settled, and exited 0 on SIGTERM in all four attempts (`checks.h0_1_idle_survival`, `sessions.A.exit`). **H0.2 true root cause of the two-session failure** (the thing that actually blocked the story): (i) proposals did not cite their governing constraints and a proposal issued before a correction was never revisited; (ii) a human-approved proposal created a standing `action.request` but no DelegationGrant, so the preparer service was refused at execute time (`docs/phase-h/h0/attempt-2` lane: `followUp.status = refused`, verdict `FORBIDDEN`). **H0.3 fix (RC lane; commit `852c4df`):** `apps/api/src/continuity/engine.ts` (`governing[]` → `reliesOn[]`, `_rN` revision id), `pass.ts` (`governingFor` port; `supersedeProposalsOnGoverningChange` → expire with `governing_set_changed:<ids>` and re-issue), `routes.ts` (`#approve` declares the preparer's one-use lane delegation via the existing `/agency/presentation` → `/agency/declare` path — the same shape `#grant` already used), `server.ts` (`governingFor` wired from the resolver; `continuityAuthorizes` also true for an approved proposal on that lane) — seal packet refrozen 0.2.25. Freeze compliance `[AGENT INFERENCE]`: no new domain object, table, schema, route or subsystem; every write goes through an existing store method or the existing agency gate; the only new *code paths* are a resolver read and a transition already available. `[USER DECISION REQUIRED]` if Moon reads "write path" more strictly, the fix must be reverted and H0 = FAIL.

Gate test for the H0 shape: `apps/api/test/continuity-session-boundary.test.ts` (new; shared helpers extracted to `apps/api/test/helpers/continuity-lane.ts`), plus `continuity-engine.test.ts` › "Phase H · proposals cite the governing set". Result: 13/13 continuity tests pass locally (`continuity-engine` 9, `continuity-core-story` 3, `continuity-session-boundary` 1); the full gate follows in the next step.

## 4. S0 verdict → TRACK lock

| probe | result | evidence |
|---|---|---|
| S0.1 platform scopes | **3** (`linkedin_post`, `x_thread`, `newsletter_post`) ≥ 2 | attempt-4 `checks.S0_1_platform_scopes` |
| S0.2 one brand-level constraint governs all | project-scoped soft constraint `Stop using exaggerated hooks. Keep the tone professional.` applied on all three lanes | `checks.S0_2_brand_constraint_governs_all` |
| S0.3 Platform-A proposal → Platform-B proposal cites the constraint | X proposal approved → held → confirmed → settled (Outcome cites) → newsletter proposal `reliesOn ∋ constraint` | `checks.S0_3_platform_b_proposal_carries_constraint` (PASS in attempts 3 and 4) |
| S0.4 no new domain machinery | only existing routes used | `checks.S0_4_no_new_machinery` |

**S0 = PASS → `TRACK = 02` (Content Repurposing Across Platforms) locked.** WS-1 Track-02 copy allowed; WS-8 cross-platform shape required (Platform A = LinkedIn, Platform B = X thread, third lane newsletter available).

## 5. `LIVE_FOOTAGE_SOURCE`

`EXISTING` assessed: the 2026-08-26 canary left ledger/JSON evidence (`docs/EVIDENCE_PACKET_PUBLIC_20260826.md`, `.agent-tmp/evidence-20260826/C-live-observation.jsonl`) but **no visual footage of the live engine identity** → not acceptable as footage. `EARLY_CAPTURE` preconditions: H0 PASS ✔ (attempt 4, on the fixed lane); demo-path surfaces LANDED ✘ (fix uncommitted; no `rc7` yet); Broker boundary ✔ (existing); `LIVE_SESSION_CAP = 4` ✘ (see §7 — the existing cap is a rolling-24-hour instance cap, installed value 3 per D-018; no per-session cap exists); one-send ✔; governed pipeline ✔; installed instance untouched ✔.
**Selection: `EARLY_CAPTURE` (conditional)** — becomes permitted once `rc7` lands and Moon rules on the cap binding (§7); `FINAL_CANARY` stays fallback-only. Footage provenance rule acknowledged: every capture records its commit hash.

## 6. WS-7 raw-hit inventory (owner adjudication pending)

`docs/phase-h/ws7/RAW_HITS.md` — 12 tree hits, 24 reachable-history hits, three fixture-shaped families (test JWTs in the Broker client test, `sk-live-…` placeholders in the adapter HTTP test and their quotation in the 08-10 audit dossier, `password=`-shaped literals in tests and the launcher template). No private-key, AWS, GitHub, Slack, Google, bearer or `.env` hits anywhere. `tree_secret_verdict = OPEN`, `history_secret_verdict = OPEN` until Moon adjudicates each row. Scanner: regex+entropy script (no gitleaks/trufflehog installed); binaries and blobs > 4 MB not scanned.

## 7. Bindings (§14) and the two rulings Phase H needs

| directive term | bound to | note |
|---|---|---|
| journal session identity (invariant A, CAP key, §9) | **none exists in the authority journal** — `continuum_instance` is an immutable singleton (instance, not session); `lastRestartAt` = in-memory `processStartedAt` exposed by `/api/health` | Phase H evidence uses **process-lifetime identity = pid + `lastRestartAt`** (recorded in every session log and `h0-evidence.json`). It is process-aligned and server-established but *not journaled*. `[USER DECISION REQUIRED]` (a) accept process identity for H0/§9 (recommended for the jam; derived, zero new write path), or (b) require a journaled boot marker — a new write path → prohibited under the freeze unless Moon rules an exception. |
| `LIVE_SESSION_CAP = 4` (§6.4) | existing `packages/controller/src/minds-task-safety.ts`: one credential-wide **rolling 24-hour** attempted-send cap (`maxAttemptedSendsPerWindow`; installed instance = 3, D-018/D-023 H2), enforced at the pre-send choke point with a refusal receipt | a per-journal-session cap cannot be keyed without a journal session identity (row above). `[USER DECISION REQUIRED]`: (a) keep the existing rolling cap (3 on the installed instance) and disclose "per-24h instance cap" instead of "per-session cap = 4" in README/video; or (b) raise the installed cap to 4 by Moon's own configuration change; or (c) implement a per-process cap keyed by `lastRestartAt` — a code change at the pinned choke point during the freeze. Recommendation: (a). |
| evidence directory | `docs/phase-h/` (`ws0/`, `h0/attempt-N/`, `ws7/`, this file) | mapped in `PROJECT_STRUCTURE.md` at commit |
| release tag | `rc7-elevation` (successors `rc7.1-elevation`, …; append-only) | — |
| existing live-Minds evidence | `docs/EVIDENCE_PACKET_PUBLIC_20260826.md`, `docs/LIVE-MINDS-*-2026-08-11.json`, `.agent-tmp/evidence-20260826/` (untracked) | no visual footage |
| SAMPLE lane / sample-seed / demo-reset / receipts / `applied[]`/`reliesOn[]` / Broker | existing `scripts/dev-instance-main.ts`, `scripts/sample-seed.ts`, `bin/demo-reset`, gate receipts, resolver `applied[]`, proposal `reliesOn[]`, Keychain Broker | no parallel variants created |

## 8. Deviations

| row | deviation | owner ruling |
|---|---|---|
| — | none self-authorized. The H0.3 code change is reported in §3 with its freeze analysis for Moon's confirmation; it is not tagged, published, or claimed beyond `OBSERVED`/local `PASS`. | pending |

## 9. Next actions (executor, reversible) / owner boundaries

Executor: gate the fix (`pnpm check`, Studio tests), commit, exact-tag gate for `rc7-elevation` (fresh clone of the tag → H0-shape smoke via the same script) → bundle + sha256 → WS-1/WS-8 copy → interim report update. Owner: observe the BUIDL form (§2), adjudicate `RAW_HITS.md`, rule on §7 (session identity, cap), decide `PUSH`/publication and the canary.
