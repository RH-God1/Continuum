# PHASE H — CANONICAL RELEASE DIRECTIVE
## Continuum / Colophon → Creative Minds Jam #1 (DoraHacks)

> Transcribed verbatim from Moon's transmission to the Code session on 2026-08-27 (~22:00 CST). Document class per §0.1: **PLAN / RULING** — never an execution report. Executor bindings (§14) are recorded in `docs/phase-h/INTERIM_CHECKPOINT.md`; execution evidence lives under `docs/phase-h/`.

**Document class:** PLAN / RULING per §0.1. This is not an execution report and must never be cited as one. It becomes the basis of an execution report only through returned evidence.
**Status:** CANONICAL upon owner transmission to the Code session.
**Amends / extends:** `docs/EXECUTION_PLAN_R3.md` (Phase H). Suggested location: `docs/PHASE_H_CANONICAL.md`. Owner may assign a decision-log ID.
**Owner:** Moon — sole approver of all irreversible, outbound, and spend-bearing decisions.
**Executor:** Claude Code session.
**Supersedes:** GO-RESTART, GO-CANARY (see §0.4 — superseded with purpose pointers, not silently closed).
**Standing constraints:** FEATURE FREEZE remains in force — no new domain objects, schemas, write paths, or subsystems. All existing G2 invariants, one-send semantics, human-confirmed outbound actions, and the two-ledger cost model remain binding. Nothing in this directive relaxes any of them.
**External facts:** Deadline (2026-08-28), video length (1.5–2 min), three Tracks, and repo + video + persistence-demonstration requirements were confirmed against indexed public competition material. The live DoraHacks form observed in WS-0 is the final authority; where they conflict, the form wins.

**IMMEDIATE PARALLEL START:** `H0 ∥ S0 ∥ WS-0 ∥ WS-7-prep`. The single first observation, before all else, is WS-0A deadline capture — the H0 timebox cannot be computed without it.

---

## 0. VOCABULARY, STATUS DISCIPLINE, AND REPORTING CONTRACT

### 0.1 Evidence vocabulary (frozen)

| Term | Meaning |
|---|---|
| `PLAN / RULING` | Unexecuted specification. |
| `OBSERVED` | Actually seen during execution; gate not yet satisfied. |
| `PASS` | All machine/human requirements defined by the gate are satisfied **and supporting evidence exists**. |
| `LANDED` | Implementation + required tests/evidence have entered the designated release tree. |
| `PUBLISHED` | Public repository / artifact accessible from a logged-out surface. |
| `SUBMITTED` | DoraHacks has accepted the Final Submit. |
| `CONFIRMED_COMPLETE` | The submission receipt has been saved. |

Negative and terminal states are equally valid report statuses and carry the same evidence rigor: `FAIL`, `NO_GO`, `PUBLIC_RELEASE_BLOCKED`, `FAILED` (evidence-referenced tag), `SUPERSEDED`.

### 0.2 Status discipline

A status may never exceed its evidence — in either direction. The sequence is always: **artifact proves the gate → only then may the report say PASS.** Narrative alone proves nothing. A directive defining PASS criteria never licenses a report to declare PASS.

### 0.3 Execution report contract

**Interim OBSERVED checkpoint** — emit as soon as the following exist, before deep workstream execution:
1. `DEADLINE_OBSERVED` (ISO timestamp with timezone, from the actual DoraHacks form) and the computed absolute `H0_TIMEBOX = DEADLINE_OBSERVED − 6h`.
2. Observed mandatory form fields: video length constraint, Mind ID / Mind Email fields, track selection field, any live-URL field, edit-after-submit semantics.
3. H0 attempt-1 result: reproduction status of the restart failure and suspected root cause.
4. S0 verdict and resulting `TRACK` lock.
5. `LIVE_FOOTAGE_SOURCE` selection (§3.5).
6. WS-7 scanner raw-hit inventory awaiting owner adjudication (if any).

**Final execution report** — per gate/workstream: `{status ∈ vocabulary; evidence: artifact paths + SHA256 where applicable; owner rulings consumed}`. Include a deviations table, which must be empty or reference an explicit owner ruling per row.

**Deviation rule:** the executor never self-authorizes deviations, never downgrades a BLOCK, never bypasses a cap, and never advances a status beyond its evidence. Any deviation from a pre-committed conditional in this directive requires a new owner ruling first.

### 0.4 Supersession record

- **GO-RESTART** — superseded. Its restart-resolution purpose is absorbed by H0.
- **GO-CANARY** — superseded as a standalone gate, not silently closed. Its FLOOR-tier two-session purpose is now satisfied by **H0 deterministic two-session proof + owner live canary on the exact release tag** (§10.3).

---

## 1. H0 — PERSISTENCE / RESTART GATE (BLOCKING)

**Lane:** 100% SAMPLE/stub lane. Zero spend. Zero live Mind calls. Restart debugging never uses real Minds as validation. All work occurs in the release-candidate/dev lane; the protected installed instance is untouched.

**Steps:**
- **H0.1** Reproduce the prior restart failure (the class previously associated with PID 87298).
- **H0.2** Identify the true root cause.
- **H0.3** Fix in the RC/dev lane only.
- **H0.4** Session A completes a state change (creates the governing constraint).
- **H0.5** Terminate cleanly.
- **H0.6** Start Session B.
- **H0.7** Do **not** re-enter Session A's creator instruction.
- **H0.8** Machine-verify that Session B's Proposal/Outcome is genuinely governed by Session A's memory, per invariants A–D below.

**PASS invariants (all machine-verifiable, all required):**
- **A — Session identity.** `journal_session_id(A) ≠ journal_session_id(B)`. One session-boundary definition holds throughout Phase H: **authoritative journal session identity aligned to process lifetime.** The same definition is used by the CAP key (§6.4) and the Colophon projection (§9).
- **B — Memory causality.** The Day-2 Proposal's `applied[]` or `reliesOn[]` directly contains the governing-constraint ID created in Session A.
- **C — Negative claim.** Session B's user-input evidence proves the governing constraint was **not re-entered**. SAMPLE synthetic evidence may retain the complete Session B input record. Live/public evidence proves input-set completeness (counts/hashes) while sensitive raw input uses a controlled or redacted representation — no precedent is established that full raw user input must ever be publicly exposed.
- **D — Boundary projection.** The derived projection (§9) holds end-to-end: Session A terminated → Session B started → inherited memory reference identifiable → no governing re-input → new Proposal cites/applies the inherited constraint.

**H0 blocks:** WS-8 script freeze; any public persistence claim; `EARLY_CAPTURE` footage; the owner live canary; final video story lock.

**Timebox:** H0 must be PASS by `H0_TIMEBOX` (absolute time from §0.3). If H0 is still FAIL at `H0_TIMEBOX`: `PERSISTENCE_SUBMISSION = NO_GO` — no Final Submit; the failure is recorded honestly with full evidence and is never masked through video editing. The executor cannot soften this outcome; any deviation from NO_GO requires a new owner ruling.

---

## 2. S0 — TRACK CAPABILITY PROBE (BLOCKING FOR TRACK, COPY, AND STORY SHAPE)

**Question:** Can the current rc6/G2 data model and scope express at least two platform-specific adaptations governed by one brand-level constraint, with zero new domain machinery?

**Probe (SAMPLE lane, zero spend):**
- **S0.1** Enumerate platform scopes expressible in the current model. Requirement: ≥ 2.
- **S0.2** Create one brand-level constraint whose scope governs both.
- **S0.3** Produce a Platform-A proposal under that constraint, then a Platform-B proposal; verify the Platform-B proposal's `applied[]`/`reliesOn[]` carries the constraint. (This is a dry run of the exact WS-8 shape.)
- **S0.4** Confirm zero new domain objects, schemas, or write paths were required.

**S0 PASS →** `TRACK = 02` (Content Repurposing Across Platforms) locked → WS-1 Track-02 copy allowed → WS-8 cross-platform shape required.

**S0 FAIL →** automatic fallback: `TRACK = 01` (Audience Growth & Community Engagement). Do **not** build machinery to preserve Track 02. The feature freeze takes precedence over Track beautification.

**Track-01 fallback claim constraint:** fallback copy claims only demonstrated capability — persistent, creator-controlled voice and rules across sessions, framed as serving audience trust and consistency. No audience-growth, engagement, retention, or reach claims: Continuum does not measure them, and every public claim maps to evidence.

---

## 3. WS-0 — SUBMISSION MECHANICS (STARTS IMMEDIATELY)

### 3.1 WS-0A — Observe the actual form
Open the real DoraHacks BUIDL flow now. Record as OBSERVED: exact deadline timestamp; all mandatory fields; video length constraint; Mind ID / Mind Email fields; track selection field; any live-demo-URL field; draft/final-submit semantics.

**Mind ID rule:** never displayed on ordinary judge-facing UI (`Engine: Minds — Live` / `Powered by Minds` only). The raw canonical Mind ID lives in the proof layer under masking review — and is supplied verbatim in organizer-only form fields if the form requires it. There is no contradiction between these.

### 3.2 WS-0B — Draft strategy (pre-committed branches)
- Form provides only *Save Draft* → reach draft-complete state as early as possible; Final Submit at the planned time.
- Form explicitly states submitted entries remain editable before the deadline → an early mechanically-complete submission is acceptable.
- Editability cannot be confirmed → do **not** perform a premature irreversible Final Submit.

### 3.3 WS-0C — Logged-out verification
Every submitted link — repository, video, README, technical docs, evidence, any demo URL — is tested from a logged-out browser. The standard is not "my account can open it"; it is **"an anonymous judge can open it."**

### 3.4 Hosted-demo contingency (pre-committed shape)
No hosted deployment task exists unless the actual form mandates a live URL. If mandated: minimal, zero-credential SAMPLE-lane hosting with demo-reset enabled and no live-Minds exposure; the owner confirms the hosting target before it goes live. No other deployment work is authorized.

### 3.5 `LIVE_FOOTAGE_SOURCE` ruling — `EXISTING | EARLY_CAPTURE | FINAL_CANARY`
Recorded in the interim checkpoint. Selection rules:
- **Default: `EARLY_CAPTURE`**, permitted only when all hold: H0 PASS; demo-path surfaces LANDED; existing controlled credential/Broker boundary; `LIVE_SESSION_CAP = 4`; one-send semantics intact; the exact governed pipeline; installed instance untouched.
- **`EXISTING`** acceptable if existing live evidence shows the live engine identity through the governed path and contains the required content at usable visual quality.
- **`FINAL_CANARY`** is fallback-only and is never the sole footage plan — the video must not be able to fail with a last-hour platform-side problem.

**Footage provenance:** every capture records its build ref (commit hash). Any demo-path UI change after capture invalidates the footage pending revalidation or re-capture.

---

## 4. WS-7 — PUBLIC RELEASE AUDIT

**Adjudication state machine:** scanner hit → owner adjudication → verdict ∈ `{TRUE_SECRET, FIXTURE, FALSE_POSITIVE}`. Only `TRUE_SECRET` moves the release to `PUBLIC_RELEASE_BLOCKED`. Entropy hits and fixtures never block on their own.

**Dual verdicts, reported separately:** `history_secret_verdict` and `tree_secret_verdict`. History-clean and tree-clean are distinct checks; **both must be CLEAN** before real Git history may be published.

**Preferred path (both CLEAN):** publish the genuine competition development history — exactly **one public branch and one final release tag**, no internal tag set. Real commit history is hackathon provenance: it demonstrates the product evolved during the Jam period.

**Fallback path (`TRUE_SECRET` or unpublishable material in reachable history):** create a clean-tree public release repository from the audited final tree. The private authoritative history is never rewritten. The public README must state: *public repository is a sanitized release tree derived from the authoritative private development repository; development provenance available to organizers on request.* It is never presented as complete history. The clean tree is itself scanned before publication.

**License:** `MIT`, contingent on the third-party/publicability audit confirming no incompatible material. Add `THIRD_PARTY_NOTICES.md` where applicable.

---

## 5. WS-1 — POSITIONING (LOCKS ONLY AFTER S0)

- **Product positioning:** *Never reconstruct your creative state.*
- **Track-02 solution line:** *Continuum preserves creator decisions across repurposing sessions, so every new platform adaptation begins with the lessons of the previous one.*
- **Minds relationship (must be unmistakable):** Minds provides the persistent agent; Continuum turns persistence into trustworthy, creator-controlled behavioral change — and can prove the behavior changed.
- **Claims discipline:** every public claim maps to evidence. This binds the README, the DoraHacks BUIDL text, and the video script equally. If `TRACK = 01`, the §2 fallback claim constraint governs all copy.

---

## 6. WS-5 — MINDS / CAP / GOVERNANCE SURFACE

### 6.1 Public engine identity
Ordinary UI: `Engine: Minds — Live` / `Powered by Minds` (non-sensitive alias permitted). Path: normal UI → *View proof* → controlled engine provenance. Raw Mind ID per §3.1.

### 6.2 Unified pipeline
Live Minds generation and the SAMPLE engine traverse the same constraint / validation / refusal / explanation pipeline. SAMPLE is explicitly labeled **evaluator mode**: it reproduces the entire flow without credentials or spend. The two evidence classes serve different purposes and never impersonate each other: SAMPLE proves the logic is reproducible; live proves the logic governs a real persistent agent.

### 6.3 Credential rule
The live demo reuses the existing controlled secret/Broker boundary only. No demo-only `.env → Minds` side path. No new credential path of any kind.

### 6.4 `LIVE_SESSION_CAP = 4` — structural mechanics
- Counts **real generation / spend-bearing Mind calls only**; health, status, polling, and read-only checks are excluded.
- **CAP key = authoritative server-established journal session identity** (§1 invariant A). The client cannot supply or alter it.
- Reset occurs only when the system formally establishes a new journal session. Opening any live session is itself an owner-gated action, so cap reset via session churn is owner-visible by construction. The cap is a per-session burst limiter; the budget bound remains where it already lives, in the metered-ledger controls.
- **Enforcement point:** the same final choke point as one-send, before the provider call. Flow: owner confirms intended send → authoritative cap check → if `used < 4`, send; else **provider not contacted, spend = 0, refusal receipt appended.**
- **No in-flow override exists.** No "confirm anyway," no admin bypass, no owner override, no emergency override — an owner-confirmed fifth call is still refused. Raising the cap requires: end the current session → owner issues an amendment ruling → new configuration applies to subsequent sessions only.
- Automatic retry never consumes a live call. Any further real call returns to owner confirmation.

### 6.5 N+1 refusal receipt
Preserved as technical-judge evidence in the README path (*"Want to inspect the safety boundary?"* → `Call 5/4 blocked · Reason: per-session live-call cap · Provider contacted: no`). **Excluded from the main video** — it would distract from the creator story.

---

## 7. WS-8 — CANONICAL DEMO STORY (BLOCKED BY H0; SHAPE SET BY S0)

**Track-02 canonical shape (mandatory when S0 PASS):**

> Session A / Platform A — creator starts from one source item → Continuum produces a platform-specific Proposal → the output over-reaches → creator: *"Stop using exaggerated hooks. Keep the tone professional."* → **Remembered** as a brand-level governing constraint → **real session boundary** → Session B / Platform B — creator says only *"Continue this campaign."*, re-explains nothing → the Platform-B adaptation is already shaped by the Session-A constraint → **Shaped by a remembered constraint** → **Why?** → **View proof.**

A same-platform Day 2 is **non-compliant** under Track 02 — it demonstrates cross-session persistence but not a Track-02 solution. S0.3 verifies this exact shape in advance.

**If `TRACK = 01` (fallback):** same persistence spine; single platform permitted; all copy under the §2 fallback claim constraint.

**One story carries six judging tasks:** Track fit · persistence · Minds integrality · behavioral continuity · creator control · Colophon proof. This density is the target; nothing is added around it.

---

## 8. DEPENDENCY PROMOTION RULE (WS-2 / WS-3 / COLOPHON SLICES)

**Any WS-2 / WS-3 / Colophon surface element directly traversed by the canonical WS-8 demo path inherits P0 status.** The remainder of those workstreams retains its original lower priority.

- WS-2 full Today page → P1. The traversed *Where you left off / What changed / What's next* beats → **P0 slice**.
- WS-3 full explanatory UX → P1. The traversed *Why? → human-readable explanation → View proof* chain → **P0 slice**.
- WS-4 (Memory-as-Control full page) and WS-6 (confirmation-tier copy) → P2: complete only if time remains. Tier *enforcement* already exists and is not in scope here — only copy was ever deferred.

This rule is canonical text, not something the executor infers.

---

## 9. COLOPHON SESSION-BOUNDARY PROOF (DERIVED ONLY)

No new `SessionBoundaryReceipt` domain object — that would violate the freeze. The proof is a **read-only projection** derived from the existing journal/session identity plus existing receipt/evidence records, proving at minimum:

1. `session_id(A) ≠ session_id(B)`
2. Session A terminal/closed evidence
3. Session B started evidence
4. Inherited memory reference identifiable
5. User re-input of the governing constraint = **none** (per §1 invariant C, with the SAMPLE-vs-live redaction rule)
6. Day-2 Proposal `reliesOn[]` / `applied[]` points to the Session-A constraint

This projection is the verifier of the video's cut: *"nothing re-explained"* stops being voiceover and becomes a verifiable claim. It is a proof projection, not a new authority primitive.

---

## 10. EXACT-TAG GATE, PUBLICATION, AND OWNER LIVE CANARY

### 10.1 Tag semantics — append-only
Published or evidence-referenced release tags are **immutable**. If `rc7-elevation` fails its exact-tag smoke, it remains forever as a `FAILED` evidence object; after the fix, create a successor tag (`rc7.1-elevation`, …). Never delete, move, force-recreate, or retarget. Only under this rule do Colophon, bundle, SHA, video, and README pointers retain meaning.

### 10.2 Exact-tag gate
Create the release tag → **fresh clone of the tag itself** → install → **deterministic two-session SAMPLE smoke in the H0 shape** (Today → Proposal → Why → View proof across a real session boundary) → PASS → bundle + SHA256. The object made public must be exactly the object that was verified.

### 10.3 Publication order
WS-7 verdicts resolved → publish the audited surface (one branch + one tag, or fallback clean-tree repo) → **post-publish hash equality:** a logged-out public clone of the release tag must hash-match the verified tag commit → WS-0C logged-out link verification → only then eligible for Final Submit.

### 10.4 Owner live canary
Runs on the **exact release tag**, through the existing credential boundary, `LIVE_SESSION_CAP = 4`, full one-send semantics. Live-evidence redaction rules (§1 invariant C) apply. The canary serves **release validation**; it is never the sole footage dependency (§3.5).

---

## 11. VIDEO

**Constraint:** ceiling per the observed form requirement (currently 1.5–2:00 from indexed material — reconfirm in WS-0). **Target ≈ 1:45**, leaving ~15 seconds of buffer for editing, pacing, and upload variance. Compress beats proportionally:

| Time | Beat |
|---|---|
| 0:00–0:20 | Problem + why: *Creators keep reteaching AI the same rules every time they adapt content for another platform.* |
| 0:20–0:45 | Day-1 correction → **Remembered** |
| 0:45–0:50 | Session boundary — clean cut labeled Session 1 → Session 2. No terminal, SIGTERM, restart-log, or test-suite footage (that evidence lives in the repo). |
| 0:50–1:15 | Day 2: *"Continue this campaign."* → the Platform-B proposal has already changed → **Shaped by a remembered constraint** |
| 1:15–1:30 | **Why?** — Session-A memory → Day-2 behavior |
| 1:30–1:40 | Minds Live identity (footage per `LIVE_FOOTAGE_SOURCE`) |
| 1:40–1:50 | **View proof** / session-boundary proof |
| 1:50– | Closing line: *"Persistence isn't enough. Continuum makes what your agent remembers actually change what it does next — under your control."* |

**Video-claims audit (required, recorded as evidence):** every claim spoken or shown in the video maps to an artifact in the release evidence set. The video is the highest-visibility claim surface and is bound by the same claims→evidence rule as all copy.

---

## 12. DEPENDENCY GRAPH AND TERMINAL CONDITION

**Parallel start:** `H0 ∥ S0 ∥ WS-0 ∥ WS-7-prep`

**Blocking edges:**
- `H0 →` WS-8 script freeze · any public persistence claim · `EARLY_CAPTURE` · owner live canary · final video story lock
- `S0 →` Track lock · Track-specific WS-1 copy · WS-8 cross-platform shape
- `WS-0 →` `H0_TIMEBOX` computation · video constraint confirmation · Final Submit
- `WS-7 →` public repository publication
- `Demo-path P0 slices LANDED →` `EARLY_CAPTURE`
- `Exact-tag gate →` owner live canary · final public release authority
- `Publication + hash equality + logged-out verification →` Final Submit
- `Final Submit → receipt →` `CONFIRMED_COMPLETE`

**Suggested order once gates clear:** WS-1 → WS-5 → WS-8 (+ promoted P0 slices) → exact-tag gate → footage/canary → video → publish → Final Submit.

**Terminal condition:** only the saved submission receipt (DoraHacks confirmation surface + BUIDL URL, stored in evidence) sets `submission = CONFIRMED_COMPLETE`.

**Hard NO-GO:** if H0 restart / two-session continuity does not PASS by `H0_TIMEBOX`, the project must not enter final release submission. The failure is never hidden through editing. This single rule is what makes Phase H a credible release plan rather than a packaging plan.

---

## 13. PROHIBITIONS AND THE FOUR-QUESTION FILTER

Prohibited for the remainder of Phase H: new domain objects, schemas, write paths, or subsystems; mobile app; multi-user collaboration; complex analytics; additional autonomous workflows; social platform integrations; new proof protocols; any new deployment project absent a WS-0-observed mandate (§3.4).

Every proposed change must answer YES to at least one of: **(1)** helps judges understand Continuum faster; **(2)** makes Minds more irreplaceable; **(3)** helps users reach value faster; **(4)** makes the public submission safer. Otherwise: don't do it.

The executor never self-authorizes deviations, never downgrades a BLOCK, never bypasses a cap, and never advances a status beyond its evidence.

---

## 14. BINDING NOTES FOR THE EXECUTOR

Bind the following to actual repo conventions and record the bindings in the interim checkpoint: the journal session-identity field name used for invariant A and the CAP key; the evidence directory for Phase H artifacts; the exact release-tag name (default `rc7-elevation`, successors per §10.1); the location of existing live-Minds evidence for the `EXISTING` footage assessment. Where this directive names a capability (SAMPLE lane, sample-seed, demo-reset, journal, receipts, `applied[]`/`reliesOn[]`, Broker path), use the existing implementation — the directive grants no license to create parallel variants of any of them.

**First artifact expected back:** the interim OBSERVED checkpoint (§0.3), led by `DEADLINE_OBSERVED` and the computed `H0_TIMEBOX`.

*End of directive.*
