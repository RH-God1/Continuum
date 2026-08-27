# G2 DELTA REPORT — Phase G2: Behavioral Continuity Core (Moon, 2026-08-27)

> task: `CONTINUUM — PHASE G2: BEHAVIORAL CONTINUITY CORE` (supersedes Phase G; video is owner work, permanently)
> delta baseline: the 17:00 CST Phase F report (tag `rc5.1-elevation` = `d65a50c`)
> this report's tree: content commit `651d543` → registry/ignore fix commit (parent of the receipt) → receipt commit = tag `rc6-elevation` target (resolve with `git rev-parse rc6-elevation^{commit}`); the bundle is created after the tag and its sha256 is reported in the handover message (the tree cannot contain its own digest)
> completion status (protocol §31): **`LANDED`** for the G2 product scope (every item SHIPPED with tests and browser evidence; DEFERRED list disclosed; owner-only actions — publication/PUSH, form submit, video, BACKUP_MANIFEST row — remain `READY_FOR_OWNER`); `independent_review: not_performed`
> epistemic enums: `NOT_ATTEMPTED | READY_FOR_OWNER | ATTEMPTED_UNCONFIRMED | CONFIRMED_COMPLETE`; `CONFIRMED_COMPLETE` only with durable evidence in this tree; `UNKNOWN` is never inferred
> rails: zero spend (every rehearsal on the in-process deterministic engine, `zeroSpend: true` in every receipt); no live Mind call; installed instance (8787) never started, stopped or read (D-018); no listeners outside the scripted 8899 lane; no history rewrite, no tag move, no force push; `BACKUP_MANIFEST.md` never committed (index blob `974930dc5b598ed64c12670d9a6f77db16ced453`, staged-untouched)

## 1. The one sentence, now executable

Outcome → memory change → changed behaviour → explainable consequence: a LinkedIn post settles; the creator records "End every draft with one verifiable fact."; the next X thread carries `遵循纠正：…` and a **shaped by #1** chip; the chip opens the boundary. Executable twin: `apps/api/test/continuity-core-story.test.ts` › CORE STORY (SIGTERM restart in the middle). Browser twin: journeys J12–J16 + J7 in `screens/qa-ledger.json`.

## 2. Per item (cut order: last kept → first cut)

| item | status | evidence | tests |
|---|---|---|---|
| P0 DEFECT-02 environment normalization (pre-seed `.agent-tmp` + task-parent dirs before the residue snapshot; detection untouched) | SHIPPED (`3a80e79`) — clean-clone first-run verify: **PASS** (exit 0, 93 s, at `d0fcca8`) | `scripts/check.ts` `SCRATCH_TASK_PARENTS`; row "clean-clone first-run verify" below | gate itself |
| A1 `corepack pnpm up` — one command → interactive Today; Sample labelled SAMPLE in UI (`today.sampleBadge` chip) and data (`/api/status.workspaceLabel`, every seeded row's review rationale `seeder:continuum.sample.v1`); idempotent seeder; retractable; real workspaces true zero state | SHIPPED | `scripts/up.ts`, `scripts/sample-seed.ts`, `scripts/dev-instance-main.ts` (`workspaceLabel: 'Sample'`), `scripts/creator-demo-seed.ts --rationale --with-newsletter-lane`; measured: lane listening 274–541 ms, `up_ready` 680–936 ms once built (fresh clone builds once, 11 s measured in the fresh clone) | `J1` (SAMPLE label true, attention 2/3) |
| A2 MD-1(b) — `/` serves Studio (302 → `/studio/#today`), Help → "Advanced → Console", `/index.html` reachable | SHIPPED (`3a80e79`) | `apps/api/test/api.test.ts` (`/` 302, `/index.html` Console) | `J10` help 5 answers |
| D1–D5 Constraint object (memory record + sidecar provenance; hard/soft; scope; expiry; supersession), pure resolver, governing set into egress/prepare, Outcome post-validation, provenance chips | SHIPPED (`3a80e79` + this tree) | `apps/api/src/continuity/{resolver,engine,store,pass,routes}.ts`; Studio `views/memory.js` boundaries section, `views/result.js` chips | `continuity-resolver.test.ts` 9, `continuity-store.test.ts` 3, `continuity-engine.test.ts` 8; `J15` (chip "#1" → Memory), `J16` |
| CORE STORY TEST (correct → SIGTERM restart → next related task → output differs → chip explains) | SHIPPED | `apps/api/test/continuity-core-story.test.ts` › "CORE STORY" | passes (112/112 api tests (18 files)) |
| C1–C4 Proposal object (restart-durable), stub proposer over settled outcomes, validator with INV-1, restart test | SHIPPED | `engine.ts proposeFromOutcome/validateProposal`; `routes.ts` approve/decline; Studio `components/proposal.js` | core-story test 3 (restart inside); `J12` |
| FB1–FB3 decline reason → candidate Constraint → confirm; recurrence suppression → Abstention; chain test | SHIPPED | `routes.ts #decline` (candidate `proposal.suppress:<platform>`), `engine.ts` suppression; Studio `views/decline.js` | core-story test 3 (FB chain); `J12` (boundary #2 "from a declined proposal") |
| AU1–AU2 Authorization object; grant UI separate from boundaries (INV-3); revoke mid-flight | SHIPPED | `routes.ts #grant/#revoke` (standing `action.request` per dependent lane + DelegationGrant on the W4 lane; `constraintWritten:false`); Studio lock button → `views/authorizations.js` | core-story test 3 (revoke halts); `J13`, `J14` (held confirmation from an auto-approved proposal) |
| T1–T3 Today budget 3; pending confirmations = ONE card; overflow fold; plain-language pass; attention metric on Sample first-open | SHIPPED | `views/today.js` (`BUDGET = 3`, `.pending-card`, folds); T2: proposal times → reader clock, validator verdict → one sentence, `concept[n]` → "draft n"; T3 metric **2 of 3** on first open (`J1`) | `tests/studio-interaction-contract.test.ts`; `J1`, `J14` |
| B bilingual parity, DEFAULT EN, missing-key test fails gate, 64-cell evidence | SHIPPED | `apps/web/studio/i18n/{en,zh-Hans}.json` key-identical (`289` keys each); 64-cell matrix re-run on the Sample lane: 64 captured, axe serious/critical 0, leaks 0, overflow 0 | `tests/studio-foundation.test.ts`; `screens/qa-ledger.json` |
| E1 `/api/health {state, queues, lastRestartAt}` + Studio banner when not `ok` | SHIPPED | `server.ts` health; Studio `#health-banner` + `applyHealthBanner` | `apps/api/test/health-api.test.ts` (7 keys) |
| H1 `CAPABILITIES.md` (by judging dimension) | SHIPPED | root `CAPABILITIES.md` (hand-written; distinct from generated `docs/CAPABILITIES.md`) | — |
| H2 `DEMO_FLOWS.md` (4 flows, reset between) | SHIPPED | root `DEMO_FLOWS.md` | flows 1–4 map to `J15/J12/J13+J14/J16+J7` |
| H3 `bin/demo-reset` | SHIPPED | `bin/demo-reset` (+ `bin/README.md`), `corepack pnpm demo:reset`; used before every harness run today (idempotent; never deletes; refuses to kill a non-dev process) | harness logs `demo_reset_ready` |
| newsletter platform contract (REQUIRED_EXPANSION discovered in rehearsal) | SHIPPED | `packages/controller/src/{creation-context-template,platform-validators}.ts` — without it the auto-approved newsletter prepare threw `PREPARATION_VALIDATORS_FAILED: platform.supported` and the lane stuck at "preparing" (`docs/LIMITATIONS.md` #181) | `packages/controller/test/platform-validators.test.ts` 17/17 |
| DEFERRED (disclosed, not attempted): search; config-file loader; multi-process runtime; live minds proposer; MD-6 scan default; notification center; command palette; MP4 anything | DEFERRED | `docs/LIMITATIONS.md` #179 | — |

## 3. Invariants (one row each; every one has a passing test before the tag)

| invariant | meaning | test (name) | status |
|---|---|---|---|
| INV-1 `MEMORY_NEVER_AUTHORITY` | validator takes no memory input; an adversarial "allow auto-send" memory row changes nothing | `continuity-engine.test.ts` › "INV-1: an adversarial memory row cannot authorize"; `continuity-core-story.test.ts` › "INV-1 + C1–C4 + FB1–FB3 + AU2 over HTTP" | PASS |
| INV-2 `ABSTAIN_DEFAULT` | no candidate / suppressed / budget exhausted / already proposed → Abstention with reason, nothing prepared | `continuity-engine.test.ts` › abstention cases | PASS |
| INV-3 `PREFERENCE_IS_NOT_PERMISSION` | constraints route never writes an authorization (`authorizationWritten:false`); authorizations route never writes a constraint (`constraintWritten:false`); separate UIs | `continuity-core-story.test.ts` (assertions on both flags); `J12` + `J13` | PASS |
| INV-4 `SCOPE_ISOLATION` | a boundary on one lane is `out_of_scope` elsewhere; other workspaces `other_workspace` | `continuity-resolver.test.ts` › scope isolation; `J16` (hard boundary on newsletter) + `J15` (X unaffected) | PASS |
| INV-5 `HARD_BLOCKS` | forbidden phrase after one regeneration → Outcome `blocked`, result route refuses, cards never show a draft | `continuity-core-story.test.ts` › "INV-5"; `J7` (refusal sheet, 3 violations, "regenerated once") | PASS |

## 4. Rehearsals a judge can run

| rehearsal | command | what it proves |
|---|---|---|
| core story with restart | `cd apps/api && npx vitest run test/continuity-core-story.test.ts` | correction → SIGTERM → next task shaped → chip explains; INV-5 block; FB chain + revoke |
| FB chain in the browser | `bin/demo-reset && node scripts/studio-browser-qa.ts --base http://127.0.0.1:8899 --out <dir> --journeys-only` | J12 (decline → boundary), J13 (grant), J16 (hard on one lane), J14 (held card), J7 (refusal) |
| one-command Today | `corepack pnpm up` | interactive Today < 60 s, SAMPLE labelled, attention 2/3 |

## 5. Standard rows

| row | value |
|---|---|
| HEAD | content `651d543`; tag target = the receipt commit (`git rev-parse rc6-elevation^{commit}`) |
| gate (`corepack pnpm check`, canonical clone) | PASS at content commit `651d543` (1264 tests: root 238 + packages 1026; 684 formal paths; `docs/STATUS.md` landing projection); `desktop:build` exit 0; `verify` identity leg PASS (build evidence bound to `651d543`) |
| api tests | 112/112 (18 files, `apps/api` vitest) |
| Studio root tests | 53/53 (`node --test tests/studio-*.test.ts`) |
| controller validators | 17/17 |
| tag | `rc6-elevation` at the receipt commit (annotated; never moved; `rc5.1-elevation`/`rc5-elevation`/`pre-elevation` untouched) |
| bundle + sha256 | created after the tag under `/Users/r/Backups/Continuum/bundles/` (`Continuum（Bundle）__<UTC stamp>__RC6-ELEVATION-20260827__<sha8>.bundle`); digest + clone-rehearsal in the handover message; `BACKUP_MANIFEST.md` row is Moon-fill (MD-3) |
| clean-clone HOME-path rehearsal: one-command up + FIRST-RUN verify + i18n key test | PASS at `d0fcca8` — HOME-path clone `~/continuum-rehearsal-g2-20260827T122850Z`: `corepack pnpm install --frozen-lockfile` exit 0; `node scripts/up.ts --no-open` (port 8903) → `up_building` → `up_ready` in **11 s** including the one-time build (interactive Sample Today; `workspaceLabel: Sample`; 1 pending proposal); FIRST-RUN `corepack pnpm verify` **exit 0 in 93 s** (P0 closes DEFECT-02: no residue failure on the first run); `tests/studio-foundation.test.ts` (i18n parity) exit 0 |
| i18n key test | PASS — `tests/studio-foundation.test.ts` › "keeps English and Simplified Chinese keys exactly equal" (289 keys each; EN default) |
| 64-cell evidence | 64 captured / 64; journeys 16/16 PASS; axe serious+critical 0; leaks 0; overflow 0 (`screens/qa-ledger.json`, `screens/index.html`) |
| attention metric (Sample first open) | 2 of 3 (`J1`) |
| independent_review | not_performed |

## 6. Defects found and repaired today (during rehearsal, not hidden)

| defect | root cause | repair | regression |
|---|---|---|---|
| Today rendered before its first load (J1 saw 0 cards) | no "loaded" marker; view showed a calm/empty state before data | `#studio-main[data-loaded]` after the first refresh; Today renders only its heading before status arrives | harness waits for the marker |
| harness `navigate()` raced `Page.reload` against a same-document hash change → J2 ran on Memory and a blind Enter pressed a boundary's **Forget** | reload of the previous entry | wait for the hash to commit and for `[data-route][aria-current]`; J2 refuses to press Enter unless a ready card's primary has focus | `scripts/studio-browser-qa.ts` |
| proof/memory matrix cells clicked boundary cards' quiet buttons | new constraint cards share `.memory-card` | selectors exclude `.constraint-card`; remember form no longer reuses `.memory-filters` | J5/J9 |
| `scopePath` briefly exposed on cards | needed for scope pickers | reverted; pickers read the continuity snapshot's per-lane resolutions | `tests/studio-api.test.ts` (unchanged contract) |
| auto-approved newsletter prepare stuck at "preparing" | `platform.supported` validator had no newsletter contract; gate recorded `completion_unknown` | newsletter contract + 4 rows + tests; semantics disclosed in LIMITATIONS #181 | `platform-validators.test.ts` |
| held-confirmation card could not open its airlock | Studio passed the prepare request id where a card ref was expected | `reviewPending` passes the card ref | `J14` |

## 7. Owner actions (Moon-owned; nothing here was done by the agent)

- Publication: no remote exists → `READY_FOR_OWNER`; after Moon creates the public repository and says **PUSH**, push branch + tags `pre-elevation`, `rc5-elevation`, `rc5.1-elevation`, `rc6-elevation`.
- Form: `docs/elevation-20260827/submission/FORM_PAYLOAD.md` (pointer updated to `rc6-elevation`); submit is never pressed by the agent.
- Video: owner work; `DEMO_FLOWS.md` is the script; `bin/demo-reset` between takes.
- MD-5..MD-8: still *recommendation, unruled*.
