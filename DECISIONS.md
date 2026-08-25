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

