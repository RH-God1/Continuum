# WS-8 — canonical demo story (Track 02) and the video script with its claims audit

> Status: script **frozen only after H0 PASS** (attempt 4, `docs/phase-h/h0/attempt-4/`) and S0 PASS → `TRACK = 02`. Shape verified in advance by `checks.S0_3_platform_b_proposal_carries_constraint` and the gate test `apps/api/test/continuity-session-boundary.test.ts`. Recording, editing and narration are owner work; this document is the product's side of the contract. Every capture must record its build ref (commit hash); any demo-path UI change after capture invalidates the footage.

## 1. The story, in product beats (what is on screen)

| beat | screen | what the creator does | what Continuum shows | evidence it maps to |
|---|---|---|---|---|
| Session 1 / Platform A | Today (SAMPLE) | opens the LinkedIn lane, confirms in the airlock | Working → settled; result with lineage | `J2–J4`, `J6` |
| the over-reach | Result | reads the draft | the draft's hook over-reaches (stub: the seeded hype line) | attempt-4 `sessions.A.stateChange` |
| the correction | Memory → Remember this | types *"Stop using exaggerated hooks. Keep the tone professional."* → **Remember** | boundary **#1**, `explicit correction`, project-wide, "Governs linkedin_post / x_thread / newsletter_post" | `J16` (form), attempt-4 `constraintId` |
| what it did immediately | Today | nothing | the open X proposal is superseded and re-issued: **Shaped by a remembered constraint · boundary #1** chip on the proposal card | attempt-4 `B_memory_causality.dayTwoProposal` (`…_x_thread_r1`) |
| session boundary | — | closes the app (clean stop) | (cut: "Session 1 → Session 2") | `sessions.A.exit` (SIGTERM, exit 0), `session-A.log` |
| Session 2 / Platform B | Today | says only *"Continue this campaign."* = presses **Yes, prepare it** | Where you left off / What changed (1 boundary) / What's next (X thread, already shaped) → held airlock → **Confirm** | `session-B-inputs.json` (no re-entry), `S0_3.heldRequestId` |
| the changed behaviour | Result (X thread) | opens the result | `遵循纠正：Stop using exaggerated hooks…` line in the draft; provenance chip **shaped by #1** | attempt-4 `S0_3.platformA.outcomeAppliedContainsConstraint = true`, `J15` |
| Why? | Result → chip | taps the chip | Memory opens on boundary #1 (source, lane, when, what it governs) | `J15` (chip → Memory) |
| Minds Live identity | mode strip | — | `Engine: Minds — Live` (footage per `LIVE_FOOTAGE_SOURCE`) | i18n `mode.live`; live footage pending §3.5 ruling |
| View proof | Result → Open receipt | taps | the proof drawer (receipt · journal · anchor · raw) | `J9` |
| session-boundary proof | — | — | the derived projection `D_boundary_projection` (session A/B identity, terminated/started, inherited memory, no re-input, Day-2 proposal cites) | attempt-4 `h0-evidence.json` |

Same-platform Day 2 is non-compliant under Track 02 — Day 2 is the **X thread** (Platform B); the newsletter lane stays available as the third platform.

## 2. Video script (target ≈ 1:45; ceiling per the form — reconfirm in WS-0)

| time | on screen | voice (EN) |
|---|---|---|
| 0:00–0:20 | title card → Today (SAMPLE) | Creators keep reteaching AI the same rules every time they adapt content for another platform. Continuum is the memory your agent can't own — and the proof that it changed what the agent does next. |
| 0:20–0:45 | LinkedIn result → Memory "Remember this" → boundary #1 | Day one: the LinkedIn post over-reaches. I say it once — "Stop using exaggerated hooks. Keep the tone professional." — and it becomes a boundary, not a permission. |
| 0:45–0:50 | clean cut card "Session 1 → Session 2" | (no voice) |
| 0:50–1:15 | Today: Where you left off · What changed · What's next → proposal card "Shaped by a remembered constraint · boundary #1" → Yes, prepare it → airlock → Confirm → X result | Day two, a different platform. I say only: continue this campaign. The X thread is already shaped by what I remembered — I re-explained nothing. |
| 1:15–1:30 | chip → Memory (boundary #1) | Why? Because Session-one memory governs Session-two behavior — and Continuum can point at the exact boundary. |
| 1:30–1:40 | mode strip `Engine: Minds — Live` (footage per `LIVE_FOOTAGE_SOURCE`) | Minds provides the persistent agent. Continuum makes that persistence trustworthy and under my control. |
| 1:40–1:50 | Open receipt → proof drawer; session-boundary projection | View proof: exact request, receipt, journal anchor — and the session boundary itself, verified, not narrated. |
| 1:50– | closing card | Persistence isn't enough. Continuum makes what your agent remembers actually change what it does next — under your control. |

Excluded from the main video by directive: the N+1 refusal receipt (README path only), terminal/SIGTERM/test footage.

## 3. Video-claims audit (every spoken or shown claim → artifact)

| claim | artifact |
|---|---|
| "becomes a boundary, not a permission" | `POST /continuity/constraints` → `authorizationWritten:false` (attempt-4 `stateChange`), INV-3 tests |
| "already shaped by what I remembered" | proposal `…_x_thread_r1.reliesOn ∋ constraint`; X Outcome `resolution.applied ∋ constraint` (attempt-4 `B_memory_causality`) |
| "I re-explained nothing" | `session-B-inputs.json`: 0 non-read inputs before the proposal; `C_negative_claim.pass = true` |
| "a different platform" | Platform A `linkedin_post` → Platform B `x_thread` (`S0_1..S0_3`) |
| "Session one memory governs Session two" | `A_session_identity` (distinct pid / `lastRestartAt`), `D_boundary_projection.pass = true` |
| "can point at the exact boundary" | `J15` (chip → Memory), Memory boundary card (#1, source, governs) |
| "Minds provides the persistent agent" · `Engine: Minds — Live` | i18n `mode.live`; live footage per `LIVE_FOOTAGE_SOURCE` (pending); `docs/EVIDENCE_PACKET_PUBLIC_20260826.md` (08-26 live canary ledger) |
| "exact request, receipt, journal anchor" | proof drawer (`J9`), `docs/MINDS_PROTOCOL.md` |
| "the session boundary itself, verified" | `h0-evidence.json › D_boundary_projection` (derived, read-only; no new domain object) |
| "under your control" | airlock confirm (`J2`), revoke halts (core-story test), decline → boundary (`J12`) |

Not claimed anywhere: audience growth, engagement, reach; production deployment; independent review.
