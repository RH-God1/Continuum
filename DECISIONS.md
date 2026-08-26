# DECISIONS — Continuum RC1 under Execution Plan R2.1

> purpose: the audit record R2.1 §7 requires — every real choice among live alternatives in 1–3 lines
> (choice · reason · strongest rejected alternative), and every divergence classified by the
> D1 / D2 / D3 deviation taxonomy. Moon rulings are recorded **with attribution** so they are never
> mistaken for Claude Code judgment (A9). Append-only: a correction is a new entry that names the
> entry it supersedes.
> authority: `docs/EXECUTION_PLAN_R2.1.md` (constraints bind) · repository facts (E1) ·
> `JAM-RULES.md` (competition requirements, once its header is signed).
> id scheme: `D-NNN`; class ∈ {D1 local implementation deviation, D2 scope discontinuity → S2 stop,
> D3 constraint conflict → S1/S3/S5 stop, FACT factual correction (no constraint impact), RULING Moon decision}.

## D-001 · 2026-08-26 · RULING (Moon, finding (a)) · authority
- **Choice:** R2.1 governs method and constraints from now on. The RC1 state produced under
  `docs/CLAUDE_CODE_WORK_ORDER.md` (`main` `4bf0dd4` untouched; RC branch `d07ee8e`…`b17d92e`;
  tag `rc1`; `docs/HANDOFF_REPORT.md`) is **repository fact under E1**. The work order carries a
  SUPERSEDED status header referencing R2.1; no dual authority remains.
- **Reason:** two live authorities defined W-numbers contradictorily; R2.1 is the later Moon-issued
  document and its E1 absorbs earlier work as fact.
- **Rejected:** keeping both documents authoritative (conflict on every W-number); re-deriving the
  RC1 work under R2.1 workstreams from scratch (S2-shaped waste, no acceptance property gained).

## D-002 · 2026-08-26 · RULING (Moon, finding (b)) · D3 resolved in the repository's favor · autonomy model
- **Choice:** Invariant 22 (`docs/INVARIANTS.md`) stands — compatible with A3 as a stricter policy
  inside the gate, and it is the submission's thesis, not its obstacle. Autonomy model = **option
  (iii)**: clock-fired autonomous *prepare* (zero spend) through the same gate, the single human
  confirmation shown as an explicit governance beat, plus the refusal beat. Fallback: option (i),
  gated autonomous local effect. **Option (ii) (delegated-spend autonomy) REJECTED.** R2.1 §5
  SUBMISSION_TARGET and W5a scene 2 amended by Amendment A1 in `docs/EXECUTION_PLAN_R2.1.md`;
  `docs/VIDEO_SCRIPT.md` Beat 2 adjusted to feature the confirm as product, not workaround.
- **Reason:** R2.1's original TARGET wording ("system fires a real Mind action under pre-delegated
  authority") would require a new ADR overturning Invariant 22 and rewriting the committed
  README/BUIDL narrative days before the deadline; (iii) keeps the visible autonomous beat and the
  real-Mind action while spend stays human-confirmed.
- **Rejected:** option (ii).

## D-003 · 2026-08-26 · RULING (Moon, finding (a)) · desktop install ceremony
- **Choice:** the old-order W4.3 *install* ceremony (install to `~/Desktop`, installed == build
  identity, `spctl` limitation record) is optional → `BACKLOG.md` B-001. Not a deviation.
- **Sequencing fact (Claude Code):** the *build* step is still required in the canonical checkout,
  because `pnpm verify`'s identity leg fails on build evidence bound to an older HEAD
  (`docs/GROUND_TRUTH_STATEMENT.md` F2, `docs/LIMITATIONS.md` #172).

## D-004 · 2026-08-26 · RULING (Moon, finding (d)) · FLOOR traversal sequencing
- **Choice:** the 2026-08-15 live evidence (probe / explanation variants) does **not** satisfy
  R2.1 §5 FLOOR ("a real Mind executed as part of the core path"). Sequence after the TCC grant:
  restart the live instance with RC bits (**APPROVED as load-bearing**) → staged canary per
  `docs/CANARY_RUNBOOK.md`; paid sends remain Moon-initiated under the standing halt line → then
  W5a scaffolds. Claude Code never initiates a send (A3, S4).
- **Note:** Moon's message ordered W0 re-execution *now*, ahead of the restart; W0 was executed
  first (this commit), the restart waits for Moon's explicit go.

## D-005 · 2026-08-26 · D1 (Claude Code) · where docs commits land
- **Choice:** W0 re-execution committed directly in the canonical checkout on
  `continuum/creative-continuity-rc1` (docs only); `continuum/rc1-dev` fast-forwarded afterwards.
- **Reason:** R2.1 (the method authority) has no worktree rule; the constraint that matters —
  no test/script opens canonical live paths, never port 8787 — is enforced by code regardless of
  where docs are committed; the canonical checkout is the only place the gate produces desktop
  build evidence, which W0 must observe.
- **Rejected:** worktree-first for docs (adds a merge step and would have hidden finding F2).

## D-006 · 2026-08-26 · FACT (Claude Code) · the handoff commit was never gate-verified
- The prior session's final `pnpm verify` PASS (log SHA `c1fa985a…`) ran in `../continuum-dev`
  at `62dfbfe`. The handoff commit `b17d92e` (= tag `rc1`) fails
  `node scripts/generate-file-registry.ts --check` in both checkouts: its projection was generated
  while `docs/HANDOFF_REPORT.md` was still untracked (`inventorySource: non-ignored-worktree`).
  Repaired in this commit by regenerating the projection *after* staging; no check weakened (E3).
  `rc1` still points at `b17d92e`; re-pointing the fallback tag is Moon's call (B-002).

## D-007 · 2026-08-26 · D1 (Claude Code) · the one authoritative test command
- **Choice:** `corepack pnpm verify` in the canonical checkout, preceded at any new HEAD by
  `corepack pnpm desktop:build` so the identity leg sees build evidence bound to HEAD. The one
  explained count is the root-gate total in generated `docs/STATUS.md` (root + 15 package suites).
- **Rejected:** `pnpm check` alone (no fingerprint / identity legs); per-package counts as the
  headline (competing numbers — the H3 failure mode).

## D-008 · 2026-08-26 · D1 (Claude Code) · how the R2.1 repo copy is amended
- **Choice:** `docs/EXECUTION_PLAN_R2.1.md` keeps Moon's pasted text byte-exact (SHA-256
  verifiable) and carries amendments in an appended §A that overrides the body where they conflict.
- **Reason:** A1 ethos (append, never rewrite) and verifiability of Moon's original text.
- **Rejected:** in-place edit of §5 (destroys the hash, blurs who wrote what).

## D-009 · 2026-08-26 · D1 (Claude Code) · JAM-RULES.md seed
- **Choice:** `JAM-RULES.md` created at the repository root from `docs/JAM_REQUIREMENTS_VERBATIM.md`
  with the five R2.1 §9 header fields as explicit `PENDING_MOON_SIGNATURE` slots plus a clearly
  labeled unsigned seed-candidate column; status `PROVISIONAL_SEED`; the W5a scope freeze does not
  consume it until signed.
- **Rejected:** prefilling the header values as if captured (Claude Code asserting Moon-owned
  facts — S5).

## D-010 · 2026-08-26 · D1 (Claude Code) · one ADR-004 redaction in the R2.1 repo copy
- **Choice:** `verify:boundary` (`no_severed_predecessor_name`, ADR-004 — a Moon decision of
  2026-08-06) rejected the byte-exact R2.1 body: its §3 clause "…/Anchor findings do not transfer"
  names the severed predecessor. The repo copy replaces that single token with the visible marker
  `⟦severed-predecessor-name⟧`; the header binds both hashes (original `db794246af61…`, redacted
  `c1a6837ccb5e…`) and the one-step verification rule. No constraint text changed.
- **Reason:** E3 forbids weakening the check; keeping the plan out of the repository would leave E1
  without a file; the token carries no constraint content.
- **Rejected:** an exemption in the boundary verifier (weakens a Moon-decided invariant); leaving
  the plan as chat-only text.
- **Flag for Moon:** confirm the redaction is acceptable as the repo copy; otherwise the file is
  removed from the repository and referenced by hash from the external backup root.

## D-011 · 2026-08-26 · D1 (Moon landing instruction, executed by Claude Code) · R3 landed
- **Choice:** `docs/EXECUTION_PLAN_R3.md` committed as received (23,872 B; SHA-256
  `e6915f7b839d6c8de4c18254c7d8c6145f47177f8457c8260ff09b838ad8a049`; transcribed from Moon's chat message — no independent
  byte source exists, so this hash is the file's identity from here on) and is the sole binding
  instruction. `docs/EXECUTION_PLAN_R2.1.md` marked SUPERSEDED (top status line + appended §B;
  marker-bounded body and both hashes unchanged). Tag `rc2` created at `16ab7df` per R3 §4 (P8: run C
  `verify` PASS at that exact commit, log `7cdaf49c…`); `rc1` unmoved, deprecated. `JAM-RULES.md`
  relocated to `docs/JAM-RULES.md` (R3's consistent path; content unchanged, quote-block hash
  `2a97a892…` preserved) — a path conflict with R2.1's root placement, resolved by the latest explicit
  instruction as R3 §10 directs, flagged here.
- **Factual deltas flagged (no constraint impact):** (i) R3 lists "Amendment A2 (cost accounting)" and
  "the standing Minds live-testing authorization" among the documents it supersedes — neither was ever
  committed; only A1 exists in the repository. R3 §3/§9.1 carry that content in full, so nothing is
  lost. (ii) The §9.1 usage cap is `[MOON-FILL]`: until the two numbers exist, no Continuum-initiated
  test invocation is started (S4). (iii) A causal ledger with `TEST`/`OUT_OF_PIPELINE_PROBE` markers
  does not exist as a distinct structure; the substrate is `mind_audit_events` (STARTED/COMPLETED per
  invocation), the durable-task tables, `rate_limit_consumptions` and `CONTINUUM_MINDS_PAID_ATTEMPT_CAP`
  — the marker and the fold are live-lane/W4 work. (iv) First causal-vs-metered reconciliation:
  `docs/GROUND_TRUTH_STATEMENT.md` §11.
- **Rejected:** leaving `JAM-RULES.md` at the root and asking (a trivial path, two consistent
  references in the binding plan); treating the missing A2 as a blocker (its content is present in R3).

## D-012 · 2026-08-26 · D1 (Claude Code) · W5a scaffold shape and a self-inflicted stray instance
- **Choice:** scene commands are thin dispatchers over what already runs: `demo:scene1` = the 22-beat
  dry run (deterministic engine, disclosed); `demo:scene3` = a new read-only ancestry fold over seven
  existing GETs (`scripts/lib/ancestry.ts`), also executed as the dry run's last beat; `demo:scene2`
  exits `scene_pending` (code 2) until W4 lands — an honest placeholder, not a stub pretending (E4).
  Dev instances for these runs live under the canonical checkout's `.agent-tmp/` on port 8791 (R3 has
  no worktree rule; the live pair is refused by code).
- **Incident, recorded:** while sampling the CLI, I started `dev-instance-main --data ""` (an empty
  variable) and it resolved the empty path to the repository root, creating `db/` and `anchor/` there
  (a fresh dev pair; `data/live` untouched, mtimes unchanged). Stopped (PID 30230, port 8791), files
  moved — not deleted — to `.agent-tmp/RC1-R3-W5A-20260826/stray-root-instance/`. Load-bearing fix:
  `scripts/lib/dev-data-root.ts` — a dev data root must be under `.agent-tmp/`, `data/dev/` or the OS
  temp dir; empty, repository-root and live paths fail closed (`tests/dev-data-root.test.ts`, executed).
- **Rejected:** committing the captured dev-instance JSON as test fixtures (100 KB of dev data; a
  synthetic fixture shaped identically is enough); building scene 2 as a scripted stub (would
  misrepresent an unbuilt capability).

## D-013 · 2026-08-26 · D1 (Claude Code; policy surface change flagged for Moon) · W4 slice mechanism
- **Choice:** the autonomous follow-up rides the existing action plane. Durable intent = the human's
  own `action.request` for a new registered capability `creation.followup.prepare` (confirmed once,
  in advance; `action.request` stays human-only exactly as the plane was designed — "the seat's path
  is execution"). Due time is derived (`dependency.settledAt + grace`) and consulted by a poll over
  the derived card projection with an injected clock (no scheduler). At the due time the follow-up
  preparer **service** principal executes the action under a human-declared delegation grant:
  STARTED-before-effect, the same confirm-time Prepare a human airlock runs (bindings and brief
  resolved from CURRENT authority — a correction recorded after the authorization is in the
  manifest), independent read-back of the live challenge, settlement + observation, notifyOwner →
  effect-notice card. The human confirms the agent's challenge through the unchanged
  `/minds-tasks/confirm`. Refusal is the gate's own re-derivation at fire time (revoked/expired grant,
  declared constraint) → `rejected_forbidden`, no retry until governance changes.
- **Policy surface change (for Moon's eyes):** a new effect domain `preparation` (in-process,
  zero-spend, expiring; no authority write, no file, no third party) and one policy lane: a service
  principal's base verdict is ALLOW **only** for `preparation` + `requiredApprover: none`, still
  subject to delegation and constraints. `local_effect` keeps its pin ("world-touching never
  self-approves") untouched; a new behavioral pin covers the new domain via the gate's own
  `previewBaseVerdict`. Recorded as Invariant 80; every prior verdict is unchanged
  (`packages/controller/test/behavioral-ci.test.ts`, `followup-prepare.test.ts`).
- **Rejected:** classifying the prepare as `local_effect` and relaxing that pin (E3); letting a
  service `action.request` (a wider lane than the objective needs); re-preparing silently after
  challenge expiry (hides state from the human).
- **Defect found by the scene-2 dry run:** the HTTP `action.request` carried no scope, so the
  standing authorization was scoped `/`, the grant's containment failed and a newsletter-only
  constraint over-applied to the X thread. Fix: the adapter declares the effect's scope from its own
  parameters (as it already declares the effect key) and the gate binds it when the request carries
  none — executed evidence in the rerun.

## D-014 · 2026-08-26 · RULING (Moon, closing ruling 1) · D-013 confirmed with a condition
- **Ruling:** D-013 CONFIRMED on one condition — a structural-enforcement test proving a
  `preparation`-domain action cannot produce egress or Minds-side cost even if mislabeled (the lane
  must be *incapable* of spend, not merely labeled non-spend). Landed this session as
  `tests/preparation-lane-cannot-spend.test.ts` (static pins: adapters receive no transport /
  coordinator / Broker handle; the follow-up port is exactly prepare/findLive/discard; the
  preparation modules never name the send/confirm/Runner path; the API binds the port to
  prepare/findLive/discard only; every preparation-domain registry entry promises no spend record;
  the single-sender gate still pins the Runner) plus a dynamic proof in
  `packages/controller/test/followup-prepare.test.ts` (a sealed Proxy port throws on any member but
  the three; the full gate path still fires and settles). D-013 is final with this test. No other new
  work started after it.

## D-015 · 2026-08-26 · RULING (Moon, closing ruling 2) · fallback tag
- **Ruling:** `rc2` @ `16ab7df` CONFIRMED as the gate-verified fallback. `rc1` (`b17d92e`) stays
  deprecated and unmoved. Later commits (`ebd9965`, `5d317ce`, `651c839`, this handoff) are each
  post-commit `verify` PASS but are NOT tagged; re-pointing is Moon's call (P8).

## D-016 · 2026-08-26 · RULING (Moon, closing ruling 3) · §9.1 test cap
- **Ruling:** `[MOON-FILL: ]` intentionally blank — the metering unit is unconfirmed, so no cap is
  invented. **NOT YET GIVEN.** Until a Moon-filled cap exists, no Continuum-initiated test invocation
  is started (R3 §10 S4). Default rule recorded: any blank `[MOON-FILL]` = NOT YET GIVEN, never assumed.

## D-017 · 2026-08-26 · RULING (Moon, closing ruling 4) · metered-delta attribution
- **Ruling:** `[MOON-FILL: ]` intentionally blank — the check has not been performed. **NOT YET
  GIVEN. Not waived.** The first reconciliation (`docs/GROUND_TRUTH_STATEMENT.md` §11) stands as
  Continuum's non-causation attestation; attribution remains Moon's account-side action.

## D-018 · 2026-08-26 · RULING (Moon, closing ruling 5) · restart HOLD, two-stage release
- **Ruling:** the W4.4 restart is on **HOLD** pending read-only confirmation of the canary's metering
  unit, the required balance, and a Moon-filled §9.1 cap. **No paid Minds invocation is authorized.**
  Release is TWO-STAGE, each requiring a new recorded Moon ruling in the next session:
  **GO-RESTART** (W4.4, zero-spend) first, then **GO-CANARY** (the spend) separately after it.
  This supersedes the "APPROVED as load-bearing" sequencing note in D-004 for execution purposes.


## D-019 · 2026-08-26 · RULING (Moon, forensic close-out (a)) · STRUCTURAL — no API start from inside a tool invocation
- **Ruling:** the agent must never start the Continuum API from inside a tool invocation. The restart
  path is LaunchServices only (`open ~/Desktop/Continuum.app`), performed by Moon. Direct execution
  of the launcher payload is prohibited.
- **Record (Claude Code, OS record only):** the RC-bit process PID 87298 was started by the launcher
  at 2026-08-26 15:55:38 local (`~/Library/Logs/Continuum/api.log`,
  `~/Library/Application Support/Continuum/api.pid`), logged `listening`, and is gone without a
  `stopping` line — see D-021. The agent's own tool invocations never started it and never will.

## D-020 · 2026-08-26 · RULING (Moon, forensic close-out (b)) · GATE AMENDMENT — W4.4 "DB byte hash unchanged" superseded
- **Ruling:** the W4.4 gate "DB byte hash unchanged" (`docs/GROUND_TRUTH_STATEMENT.md` §9 step 6) is
  superseded. Replacement gates, all required: (1) Anchor unchanged; (2) anchored-journal digests
  unchanged; (3) per-table logical-digest diff confined to declared non-authoritative tables;
  (4) replay-and-compare of the projection.
- **Fact behind it:** `data/live/continuum.sqlite` mtime moved to 2026-08-26 15:55:38 (size unchanged,
  794,624 B) at the 87298 start while the Anchor (`continuum-live-anchor.sqlite`, mtime 08-15 15:51)
  did not change — an open that writes non-authoritative state defeats a byte-hash gate without
  touching authority. Baseline for every post-restart comparison: `.agent-tmp/evidence-20260826/`
  (F1 cold pre-image, F2 logical digests), taken with the API down.

## D-021 · 2026-08-26 · RULING (Moon, forensic close-out (c)) · PID 87298 root cause UNDETERMINED
- **Ruling:** recorded as UNDETERMINED between H-R1 (harness process-group reap) and H-R2 (first-run
  RC-bit early exit). No further forensics on the dead PID. The Phase R restart — Moon-performed via
  LaunchServices, one attempt, agent observes only — is the discriminating experiment.
- **Collected evidence, no interpretation:** after the 15:55:38 start `api.log` (stdout and stderr
  both redirected there by the launcher) holds only the `listening` line; no DiagnosticReports for
  node/Continuum; `api.pid` records `nodePath /Users/r/.local/bin/node` (the 2026-08-15 process ran
  `/usr/local/bin/node`).

## D-022 · 2026-08-26 · RULING (Moon) · public-export / on-screen redaction set — `[MOON-FILL: verbatim ruling text]`
- **Recorded from the landing order only (S5 — not reconstructed):** Moon's landing order of 2026-08-26 cites
  "D-022 #4–6" as the redaction set for the public export and for on-screen fields during recording:
  **#4 mindId · #5 workspace identifiers · #6 balances.** Items #1–#3 and the ruling's own wording are not in this
  repository; Moon pastes the text here. Claude Code applied #4–#6 exactly as described in D-025 and flagged the
  on-screen fields in `docs/CANARY_SHOT_LIST.md` §2. Blank `[MOON-FILL]` = NOT YET GIVEN (D-016 default rule).

## D-023 · 2026-08-26 · RULING (Moon, "LANDING ORDER — 2026-08-26") · supersedes open phase plans; D-019..D-022 stand
- **Mission:** FLOOR lands tonight — recorded live canary + evidence packet + staged submission assets. Hard rules,
  verbatim: **H1** "Never start the API from a tool invocation. I run R0." **H2** "No confirm until the prepare
  presentation reads safetyPolicy.maxAttemptedSendsPerWindow = 3 for the live PID." **H3** "Abort: credits-shaped
  refusal at confirm #1 → stop, report exact error. COMPLETION_UNKNOWN → consumes the retry; no auto-resend; flag me."
  **H4** "No push, publish, visibility change, or history rewrite. Staging only." **H5** "Evidence records what
  happened, verbatim; unknowns stay labeled unknown."
- **Two-stage release (D-018) satisfied by this order:** GO-RESTART = Moon's own R0 via LaunchServices (executed
  22:24:59 local, PID 520); GO-CANARY = "CONDITIONAL GO-CANARY (pre-issued; valid only if R = GO and I am present)":
  balance read → Session A (LinkedIn) prepare → Moon confirms in UI → observe → Session B (X thread) → Moon confirms →
  balance read; RequestIds + terminal states + timestamps recorded live. Paid sends remain Moon's clicks (A11, Invariant 22).
- **Sequencing deltas vs `docs/CANARY_RUNBOOK.md` (latest explicit instruction wins, flagged per R3 §10):** no mid-run
  restart and no correction step in C; both kept as OPTIONAL cut items in `docs/CANARY_SHOT_LIST.md` §1/§3 for Moon.
- **Morning queue (A3), one line each — Moon rules:** license choice · export scope OK · ADR-004 disclosure stance ·
  video cut notes (correction step? on-camera restart?) · D-022 verbatim text · JAM-RULES header signature.

## D-024 · 2026-08-26 · FACT (Claude Code) · R0 was blocked by a stale launcher PID record; resolved by archive-rename
- **Observed:** `~/Library/Application Support/Continuum/api.pid` still named PID 87298 (D-019/D-021); PID absent from
  the process table, no listener on 8787, no handles on the live pair, `api.log` ending at `listening` — the launcher's
  guard (`launcher-template.zsh:354`) refused to start. The repository has no scripted recovery for this state; the
  launcher removes the record only after a verified stop (`:280`) or a failed start (`:377`) and its text delegates the
  decision to the operator. On-machine precedent: `api.pid.stale-20260814-171752`.
- **Action (Moon-instructed "resolve the state"; archive-not-delete):** `mv -n api.pid api.pid.stale-20260826-222209`
  (bytes preserved, sha256 `c4928ac0…`, 0600). No launcher execution by the agent (H1, D-019). Evidence:
  `.agent-tmp/evidence-20260826/R0-pid-record-resolution.md`.
- **Discriminating experiment (D-021):** Moon's LaunchServices start at 22:24:59 local produced PID 520, alive at
  t+0 / t+144 s / t+173 s with `listening` and no exit — the RC bits do not early-exit under LaunchServices. The root
  cause of 87298's death stays UNDETERMINED as ruled; no further forensics.

## D-025 · 2026-08-26 · D1 (Claude Code) · R = GO evidence; export-staging mechanics
- **R (≤5 min, 14:25–14:29Z):** same PID 520 at t+0/t+144/t+173 s; `/api/status` runtime and build identity both
  `dc5efc7…`, `authorityIntegrity: verified`, anchor verified, 0 issues, READ_WRITE; one zero-write
  `probe.native_recall` prepare (HTTP 200, 0 external writes / 0 provider posts / 0 authority writes, `externalReads []`)
  read `safetyPolicy.maxAttemptedSendsPerWindow = 3` (H2) and was left to expire (14:37:52Z; never confirmed).
  D-020 gates: Anchor `1f74a06e…` unchanged; 33/33 logical digests == F2; live DB bytes `2a422655…` equal F3's
  predicted write-mode rebuild hash (byte-exact replay-and-compare). Balance before-A read on the read lane
  (`keyExposed:false`); values live in the private packet only (D-022 #6).
- **Export staging (P3):** `git archive` of the tracked tree → fresh `git init` → single commit; tracked archived v12
  DB withheld (replaced by `WITHHELD_FROM_PUBLIC_EXPORT.md` carrying its SHA-256); D-022 #4–#6 applied as
  content-hash tags `⟦kind:sha256-<12hex>⟧` for IDs (full and truncated forms) and `⟦balance⟧` for absolute balances in
  docs (JSON evidence keeps valid JSON with string tags; deltas and usage buckets kept); `LICENSE` placeholder;
  `docs/EXPORT_REDACTION_NOTE.md` discloses the redaction; registry projection regenerated inside the export;
  `file-registry --check`, `verify:structure`, `verify:boundary` executed in the export. Private map:
  `.agent-tmp/evidence-20260826/export-redaction-map.private.json`. Re-runnable script in the same directory.
- **Rejected:** dropping the three `LIVE-*-EVIDENCE` JSON files from the export (would orphan cross-references);
  redacting balance *deltas* (they are the reconciliation's content; flagged for Moon's "export scope OK" ruling);
  editing `docs/JAM-RULES.md` (header values are Moon-signed; file untouched, ready for signature).

## D-026 · 2026-08-26 · FACT (Claude Code) · the recorded live canary executed; results and reconciliation
- **Executed (Moon's clicks, agent observed):** seed of six memories (after the operator incident in
  `docs/EVIDENCE_MANIFEST.md` §5) → Session A `acn_f8f49732…` confirmed 16:17:36Z, one STARTED 16:17:48Z,
  `COMPLETION_UNKNOWN` (`REPLY_NOT_FOUND`) 16:17:58Z, `settled_succeeded` via `history_recovery` 16:20:16Z → X card
  flipped to `ready` by derivation at 16:20:16Z (live AFU beat, observed) → Session B `acn_e71e09e2…` confirmed
  16:38:55Z, one STARTED 16:39:12Z, unknown 16:39:26Z, settled 16:43:41Z. Sends: 2 of cap 3; resends: 0; the retry slot
  was never used. Incident 01 (confirm clicked after challenge expiry, `CONFIRMATION_CHALLENGE_GONE`) verified as
  zero-send before proceeding. Both results: `resultKind: simulation`, `authorityEffect: none`, 3 concepts each.
- **A2:** logical digests vs F2 moved exactly by the canary + seed (preparations +2, audits +6, simulations +2,
  outbox +2, observations +2; seed-side deltas reconciled); Anchor advanced to `bc030a97…` and verifies against the DB
  copy (`verified`, `all_authority_journals`, `issues []`). Metered usage bucket 2026-08-26 +8.2470 == −Δ`creditsMinted`;
  `credits` unchanged; staging valuation accounts for the rest. Causal = metered for tonight's two invocations.
- **Not done / unchanged:** no mid-run restart, no correction step (both OPTIONAL per D-023); scene 2 live variant
  (LIMITATIONS #174); `independent_review: not_performed`. Balances live only in the private packet (D-022 #6).

## D-027 · 2026-08-27 · RULING (Moon, "PHASE 0 — FREEZE") executed · D1 notes (Claude Code)
- **Ruling (verbatim scope):** 0.1 graceful API stop per checklist (starts remain prohibited per D-019; stops are not);
  0.2 A2 replay-and-compare vs F2; 0.3 deferred gates + one full docs commit (DECISIONS, runbook amendments, handoff
  close, signed JAM-RULES); 0.4 `desktop:build` + `verify` at the new HEAD, tag `rc4`; create `rc3` at `dc5efc7` if
  absent; 0.5 `git bundle` of the full repo + refs to an off-repo path; 0.6 one-block report.
- **Executed:** 0.1 `kill -TERM 520` at 17:35:39Z (checklist SIGTERM path; the launcher payload is never executed by the
  agent), `stopping` logged, 0 listeners / 0 processes / 0 handles, cold hashes == last live read, `api.pid` archived
  as `api.pid.stale-20260827-013619`. 0.2 cold digests identical to the post-canary digests; vs F2: preparations +2,
  audits +6 (2 × STARTED/COMPLETION_UNKNOWN/COMPLETED-via-history_recovery), simulations +2, outbox +2,
  outcome_observations +2, action_state +2, action_events +30 (recovery transitions), seed-side +13/+13/+32/+65;
  **`minds_task_control_events` unchanged (2)** — history recovery is recorded in audits + action events, not as control
  events (the order's "history_recovery control events" wording does not match the schema; reported, not chased).
  Anchor advanced to `bc030a97…`, `journal-anchor verify` on cold copies = verified / issues []. 0.4 `rc3` was absent →
  created as an annotated tag at `dc5efc7` citing the committed `docs/STATUS.md` receipt (PASS 1146).
- **D1 — JAM-RULES not signed in this commit:** the five header values are Moon-owned (R3 §8, S5); the file is committed
  unchanged with `PENDING_MOON_SIGNATURE`. Moon supplies the values → a follow-up docs commit signs it.
- **D1 — bundle after the commit:** the bundle must contain the commit and `rc4`, so it is created after them; its
  manifest row is staged for the next commit and its hash is in the Phase 0 report and the session memory.
- **A2 recovery record, exact (cold image, immutable read):** per task the action plane holds `requested` →
  `authorized` → `started` → 11 `reconciling` events across both tasks → settlements: 2 × `completion_unknown`
  (initial, `reconciled:false`), 9 × `completion_unknown` (`reconciled:true`, GET-only rounds), 2 × `succeeded`
  (`reconciled:true`, "validated Minds reply recovered through GET-only history", observation ids
  `obs_14dadaf5…`, `obs_d59b2c4b…`); audits per task STARTED (`deliveryPath: none`) → COMPLETION_UNKNOWN
  (`REPLY_NOT_FOUND`) → COMPLETED (`deliveryPath: history_recovery`). Capability on both requests:
  `minds.creation.continue-work`. This is where "history_recovery" lives in the schema; `minds_task_control_events`
  stays at 2 (human pause/resume/check-once controls only — none were used).
