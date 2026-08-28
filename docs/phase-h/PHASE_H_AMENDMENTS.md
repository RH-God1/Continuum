# Phase H — AMENDMENTS (owner rulings R-H1…R-H6, canonical text)

> Document class: RULING (owner) — transcribed from Moon's closing directive (C-series) and ratified by the token `AMENDMENTS RATIFIED`. Supplements `docs/PHASE_H_CANONICAL.md`; where they conflict, this file wins (later owner rulings). Time source for this file: `docs/phase-h/time-source-capture.txt`.

## R-H1 — session identity (ACCEPT (a))

Session identity in Phase H is **process-bound session identity**: `pid` + the server-established `lastRestartAt` / `processStartedAt` (exposed by `GET /api/health`), aligned to process lifetime and **not journaled**. The Colophon artifact of §9 is a **derived process-bound session-boundary proof** (read-only projection over existing records: `h0-evidence.json › checks.D_boundary_projection`). The term **"journal session identity" is retired.** A journaled boot marker is deferred post-jam (it would be a new write path under the freeze). Public copy says "session" = process lifetime (`docs/LIMITATIONS.md` #184).

## R-H2 — live cap

**`LIVE_24H_CAP = 3`** — the existing rolling-24-hour attempted-send **instance** cap (`packages/controller/src/minds-task-safety.ts`, D-018) **supersedes** the planned per-session `CAP = 4` for `rc7`. **Owner authorization: at most 3 attempted sends in total, across all instances, until the submission receipt exists.** Implementation enforcement remains the existing per-instance pre-send rolling cap; public copy must **not** claim cross-instance structural enforcement. Accurate wording: *"A stricter owner-level total budget of three attempted sends governs all Jam live activity, while the existing implementation enforces its own pre-send rolling cap."* A restart grants no new allowance under the owner authorization. No new cap machinery. The budget authority is the owner ledger `docs/phase-h/live/ATTEMPT_LEDGER.md`, not the in-code counter.

## R-H3 — WS-7 adjudication procedure (by reference)

Per row of `docs/phase-h/ws7/ADJUDICATION_TABLE.md`, the owner rules `TRUE_SECRET | FIXTURE | FALSE_POSITIVE` (token `R-H3-VERDICTS`). Publication branch per C1.2: any TRUE_SECRET in reachable history → clean-tree fallback; all benign but verbatim secret-shaped values in committed blobs → default clean-tree fallback unless the owner explicitly overrides; all redacted-safe and zero TRUE_SECRET → real history (one branch, one tag). Verdicts received (owner token, 2026-08-28 ≈07:00 HKT; recorded by the executor at 07:03:49 HKT local, `date` on the executor machine), verbatim: «R-H3-VERDICTS: all 36 rows FIXTURE / FALSE_POSITIVE as proposed; TRUE_SECRET = 0. Real-history publication authorized, explicitly including RAW_HITS.md's historical 6+4-char previews and the eight stub-lane evidence JSONs (finding b). Sidecar eyeballed, one exemplar from each source-shape. I have personally deleted .local-raw-values.txt and verified its absence; record the owner-reported deletion.» Resulting WS-7 terminal states: **`TRUE_SECRET = 0`** (owner adjudicated) · **`TREE = APPROVED_FOR_PUBLICATION`** · **`HISTORY = APPROVED_FOR_PUBLICATION`** · **`REAL_HISTORY_PUBLICATION = AUTHORIZED`** — the C1.2 default clean-tree fallback is overridden by this explicit ruling, which names the `852c4df` `RAW_HITS.md` 6+4-character previews and the eight stub-lane evidence JSONs (`EVIDENCE_HYGIENE.md`, `CONTAINS-VERBATIM-SECRET-SHAPES`). Sidecar `docs/phase-h/ws7/.local-raw-values.txt`: **owner-reported deletion** (the owner deleted it personally after eyeballing one exemplar per source-shape); the executor verified its absence **by name only** at 2026-08-28 07:03:49 HKT in the original worktree, the clean Phase H worktree, the exact-tag clone, `~/.Trash` and a home-directory name search — its content was never read, printed, summarized or copied by any executor.

### R-H3 closure vocabulary (owner, closing directive fold-in)

WS-7 terminal states are:

- **`TRUE_SECRET = 0`** (owner adjudicated)
- **`TREE = APPROVED_FOR_PUBLICATION`**
- **`HISTORY = APPROVED_FOR_PUBLICATION`**
- **`REAL_HISTORY_PUBLICATION = AUTHORIZED`**

Bare "CLEAN" is **retired** for WS-7. The closing directive's C4 precondition "WS-7 CLEAN" now reads **"`REAL_HISTORY_PUBLICATION = AUTHORIZED` (or owner-selected fallback)"**.

Rationale: **the repository contains owner-adjudicated secret-shaped fixture material; this ruling approves its publication — it does not claim its absence.**

Pre-decided GitHub response: push-protection or secret-scanning alerts on the `sk-live`-shaped fixtures are **expected**; resolve them via the platform's test-value / false-positive flow; any push-protection prompt is **owner-clicked**; **never history rewrite**.

## R-H4 — H0.3 (`852c4df`) freeze reading

`852c4df` is retained as a **narrow corrective freeze exception, ratified post-execution**. Ratification ≠ retroactive authorization: at execution time the change exceeded the strictest freeze reading; the executor disclosed it, provided a revert path, and the owner adjudicated afterwards. Scope of the exception: corrective repair to existing Proposal / Authorization / Delegation semantics (proposals cite their governing constraints and are re-issued when the governing set changes; an approved proposal declares the preparer's one-use lane delegation through the existing agency gate); **no new domain object, schema, subsystem, or external capability.** Any further write-behaviour change before submission requires its own ruling (successor tag `rc7.1-elevation`, …).

## R-H5 — the DoraHacks BUIDL form (owner-only)

The executor never logs in or enters the form. The owner observes the §3.1 fields (deadline, mandatory fields, video-length constraint, Mind ID / Mind Email fields, track selection, live-URL field, draft/final-submit semantics) and relays them; the observed form wins over the public page. Status at ratification: **OBSERVED** (owner, verbatim at `AMENDMENTS RATIFIED`, 2026-08-28 ≈07:10 HKT): «Owner personally inspected the authenticated DoraHacks BUIDL form on 2026-08-28, approximately 03:18–04:04 HKT. PRE-SUBMIT return/edit behavior was directly observed: the owner could navigate back among Outline / Details / Team / Contact / Submit and revise fields before Final Submit. No verbatim post-Final-Submit editability wording was captured, so post-Final-Submit editability is not relied upon.» Observed mandatory fields as relayed by the owner: project name; logo; problem/vision; category (AI / robotics); GitHub/GitLab/Bitbucket URL; project website (optional); demo video; at least one public social link; BUIDL details; Telegram primary contact; backup contact; Mind ID; Mind email; Mind wallet; Minds account registration email; Track (Track 02 「跨平台内容再利用」/ Content Repurposing Across Platforms observed and selected as the canonical target); organizer / team / contact questions. No live-demo-URL mandate was observed (project website is optional) → §3.4 hosting stays `NOT_ATTEMPTED`; no on-form video-length text was relayed → the public page's 1.5–2 minutes governs; the Mind ID field is organizer-only and receives the raw ID verbatim per §3.1. **WS-0B ruling (owner, verbatim):** «PRE-SUBMIT editing is OBSERVED. POST-FINAL-SUBMIT editability is UNCONFIRMED and is not relied upon. Perform one deliberate Final Submit only after repository, video, public links, owner-only fields and claims audit are final, while preserving failure buffer.»

## Terminology sweep (C2.7) — result

`grep -rnE 'LIVE_SESSION_CAP|CAP\s*=\s*4|5/4|per-session cap|journal session'` over README*, CAPABILITIES, DEMO_FLOWS, `docs/`, Studio strings, proof-layer strings, `packages/*/src`, `apps/api/src`: **zero code-tree hits** (no escalation); docs hits only in `docs/PHASE_H_CANONICAL.md` (the owner's directive — kept verbatim), `docs/phase-h/INTERIM_CHECKPOINT.md` and `docs/phase-h/EXECUTION_REPORT.md` (execution-time reports — never edited; corrected by the appended addendum and this file). Judge-facing copy (README "Want to inspect the safety boundary?", `CAPABILITIES.md`, `WS8_STORY_AND_VIDEO.md`) already states the rolling-24-hour cap and process-bound session wording.

## Standing rule (new)

Every subsequent report or evidence header states its **time source** (e.g. `git commit time`, `date -u` capture file, screenshot clock). See `docs/phase-h/AUTHORITATIVE_TIMELINE.md`.

## R-H6 — goal ruling (R2.2 §1, owner-ratified; appended verbatim at `AMENDMENTS RATIFIED`, decision (8))

> «1. GOAL RULING (record verbatim): the 10:00 internal target is superseded.
>    Governing deadline = official 2026-08-28 23:59 HKT. Internal target:
>    Final Submit ≤ 21:30, hard line 22:30. Original latest-safes restored:
>    R-H3 by 14:00, live take by 17:00, push by 19:00.»

Source: the R2.2 amendment (owner-ratified; supersedes R2.1 §5–6 where stated), received by the Claude Code executor on 2026-08-28 and transcribed in full outside the tagged tree. `H0_TIMEBOX` (2026-08-28T17:59:00+08:00) is unaffected; H0 is PASS.

## Ratification note (`AMENDMENTS RATIFIED` received 2026-08-28; recorded 2026-08-28 07:14:24 CST — time source: executor machine `date`, `date -u` 2026-08-27T23:14:24Z; NTP unverified)

- The R-H3 and R-H5 fills above are the owner's verbatim tokens; R-H1, R-H2 and R-H4 stand as written.
- Landing: this file and the other twelve C2 paths are landed as one docs-only commit on the local branch `release/rc7-public` (created at `bbd87c0`); `rc7-elevation` (`140dc85`) is unchanged; the public branch name is `main`.
- Execution logs cited by `EXECUTION_REPORT.md` (`h0-smoke.log`, `verify-first-run.log`, the session logs) are git-ignored and not in the tree: **referenced local execution evidence is retained privately and can be provided to organizers on request.**
- Real-history publication is authorized (R-H3): exactly one public branch and one public tag.

## R-H7 — rc7.1-elevation / rc7.2-elevation successors (owner ruling 2026-08-28, DECISIVE MODE; recorded by the executor)

> «The Chinese SAMPLE fixture on an English judge-facing surface is classified a **judge-facing presentation defect**, discovered by sanctioned rehearsal, remediated via bounded successor release **rc7.1-elevation** per the on-disk `RC7_1_ENGLISH_FIXTURE_PLAN`.» (TAKEOVER & FINAL RUN DIRECTIVE (R3) §0; verbatim record in the closing package `TAKEOVER_DIRECTIVE_R3_RECORD.md`.)

- Succession: annotated tag `rc7.2-elevation` (tag object `2db2a47e5c6485335d30b9e4ae1dc6a928535195`) → commit `984956f571f3610a23dd4876aa1eee7688d9d173` on `release/rc7-public`, succeeding `rc7.1-elevation` (tag object `7a6cbc1cfe3cb65f2f0717b49670b852732bc65c`) → commit `fda92e977159e0118b12050bd9f0887330b8abba`; three commits after `0a214d0`: `83d8435` (English SAMPLE fixture, deterministic presentation, exact-string pins, truthful WS-8/DEMO/CAPABILITIES wording, gate bookkeeping) and `fda92e9` (scene-2 preparer authorizations in the seed, English preparer brief label, empty-state copy + cold-start journey gate test) and `984956f` (the Studio's project-wide "Remember this" sends the project scope path — finding 4d). `rc7.1-elevation` and `rc7-elevation` (`140dc85`) are retained as history; nothing was moved or rewritten.
- Semantics unchanged: authority, memory causality, proposal behaviour, execution, settlement, proof, spend controls and live integration. The exact-tag gate per `PHASE_H_CANONICAL.md` §10.2 was re-run on a fresh clone of each successor tag (`docs/phase-h/exact-tag/rc7.1-elevation/`, `docs/phase-h/exact-tag/rc7.2-elevation/`).
- Disclosed on the way (evidence in the closing package `RC7_1_GATE_X_RECORD.md` §4): `demo:scene2` had been failing at `rc7-elevation` since `852c4df` (preparer gating); the preparer's Session-2 brief carried a Chinese label; the Studio empty-state button promised a seed it did not perform; the Studio's project-wide "Remember this" was refused by the API (400). All four fixed in the successors.
