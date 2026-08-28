# Continuum — capabilities by judging dimension (Phase G2, 2026-08-27)

> Judge-facing summary, hand-written. The generated capability *registry*
> table lives at `docs/CAPABILITIES.md` (do not edit that one by hand).
> Every claim below names the executable evidence that proves it in this
> tagged tree; nothing here is asserted without a test, a screenshot, or a
> command you can run yourself. Dimension names paraphrase the jam brief
> (`docs/elevation-20260827/submission/FORM_PAYLOAD.md`).

## 0. Positioning

**Never reconstruct your creative state.** Track 02 — content repurposing across platforms: Continuum preserves creator decisions across repurposing sessions, so every new platform adaptation begins with the lessons of the previous one. Minds provides the persistent agent; Continuum turns persistence into trustworthy, creator-controlled behavioral change — and can prove the behavior changed (two-session proof: `docs/phase-h/h0/attempt-4/`, gate test `continuity-session-boundary.test.ts`).

## 0.1 The one sentence

**A creator's memory is the authority; the model can only propose; every
outbound request is exact and confirmed by a human; a correction today
changes tomorrow's output — and the product can explain which boundary did
it.** Continuum turns *"the assistant forgot what I told it"* into four
durable objects: **Constraint → Proposal → Authorization → Outcome**.

## 1. Track fit — content repurposing across platforms

| capability | what a judge sees | evidence |
|---|---|---|
| One long-form source → LinkedIn post → X thread → newsletter paragraph, in dependency order | Today shows the next lane only when its predecessor settled; a settled card opens its result with lineage | `pnpm up` Sample; `J1`, `J6` in `docs/elevation-20260827/screens/qa-ledger.json` |
| Platform rules are server checks, shown before send | Airlock lists every validator with pass/fail; Confirm is enabled only when all pass | `J2`; `apps/api/test/minds-task-routes.test.ts` |
| Corrections carry across platforms | "End every draft with one verifiable fact." recorded after LinkedIn settled → the X thread carries `Applied remembered guidance: …` lines and a **shaped by #1** chip | `J15`; `apps/api/test/continuity-core-story.test.ts` (CORE STORY) |

## 2. Technical implementation

| capability | mechanism | evidence |
|---|---|---|
| Memory is the only authority (INV-1 `MEMORY_NEVER_AUTHORITY`) | The proposal validator has no memory parameter; authorizations are a separate object and the only input to auto-approval | `continuity-engine.test.ts` › adversarial memory cannot authorize |
| Abstain by default (INV-2 `ABSTAIN_DEFAULT`) | Without a worthy candidate the pass records an `Abstention` with a reason; nothing is prepared | `continuity-engine.test.ts` › abstains |
| Preference is not permission (INV-3 `PREFERENCE_IS_NOT_PERMISSION`) | `POST /continuity/constraints` never writes an authorization; `POST /continuity/authorizations` never writes a constraint; two separate UIs (Memory vs the lock button) | `continuity-core-story.test.ts` (`authorizationWritten:false`, `constraintWritten:false`); `J12`, `J13` |
| Scope isolation (INV-4 `SCOPE_ISOLATION`) | A boundary on `…/tasks/newsletter_post` governs that lane only; the resolver reports it as `out_of_scope` elsewhere | `continuity-resolver.test.ts`; `J16` + `J15` (X unaffected) |
| Hard blocks (INV-5 `HARD_BLOCKS`) | Forbidden phrases are machine-checked after generation; the stub regenerates once, then the Outcome is `blocked`, the result route refuses, cards never show a draft | `continuity-core-story.test.ts` › INV-5; `J7` |
| Restart durability | Pending confirmations, proposals, authorizations and outcomes live in append-only SQLite (authority + two sidecars); SIGTERM → restart → same state | `durable-challenges-restart.test.ts`; `continuity-core-story.test.ts` › restart; `docs/elevation-20260827/E2.3-DURABLE-CHALLENGES.md` |
| Exact outbound, one send | prepare → exact manifest → confirmation token → Runner one-send with GET-only recovery | `docs/MINDS_PROTOCOL.md`; `apps/api/test/api.test.ts` |
| Zero spend by construction in every rehearsal | The dev lane has no paid transport (`zeroSpend:true` in every receipt); the installed instance is never touched | `scripts/dev-instance-main.ts`; `scripts/up.ts` |

## 3. Product & usability

| capability | what a judge sees | evidence |
|---|---|---|
| Attention budget | Today shows at most **3** items; all pending confirmations fold into **one** card; the rest sits below the fold | `views/today.js` (`BUDGET = 3`); `J1` records the metric |
| Plain-language surfaces | "Not now", "Why this / Why now / Relies on", "shaped by #1", "Boundary retracted" — no ids, no paths, no balances on screen | leak scan on every one of the 64 cells (`qa-ledger.json`) |
| Bilingual parity, English default | `en` and `zh-Hans` dictionaries are key-identical (test fails the gate otherwise); locale switch persists | `tests/studio-foundation.test.ts`; `J8`; 64-cell matrix |
| Accessibility baseline | zero axe serious/critical on all 64 cells; keyboard-only confirmation; reduced motion; 44 px targets | `qa-ledger.json`; `J2`; `tests/studio-*.test.ts` (contrast, reduced-motion, keyboard baseline) |
| Degraded-state honesty | `/api/health {state: ok|degraded|recovering, queues, lastRestartAt}` drives a calm banner | `apps/api/test/health-api.test.ts` |
| One command to an interactive Today | `corepack pnpm up` → lane + labelled Sample in under 60 s on a fresh clone (measured: ~1 s once built) | `docs/elevation-20260827/G2-DELTA-REPORT.md` (clean-clone row) |

## 4. Creativity & originality

- **Outcome → memory change → changed behaviour → explainable consequence** as
  a closed loop, with the explanation rendered as a clickable provenance chip
  that leads to the exact boundary.
- **Declining is teaching.** A "Not now" reason becomes a *candidate*
  boundary; one tap confirms it; the next pass abstains on that lane and
  says why (`suppressing_constraint`).
- **Authorization as an object, not a setting.** Scope, class
  (prepare vs send), expiry, per-day limit, instant revoke — and revoke
  halts an in-flight lane before anything leaves.
- **Refusal as a designed surface.** A hard block is a first-class result
  ("regenerated once, then refused"), not an error toast.

## 5. Demo readiness & reproducibility

| item | where |
|---|---|
| Four scripted flows with a reset between them | `DEMO_FLOWS.md`, `bin/demo-reset` |
| Executable rehearsals of the core story and the feedback chain | `apps/api/test/continuity-core-story.test.ts` (3 tests, SIGTERM restart included) |
| Browser evidence, both locales, both themes, two widths | `docs/elevation-20260827/screens/index.html` (64 cells + J1–J16) |
| Delta report with epistemic status per item | `docs/elevation-20260827/G2-DELTA-REPORT.md` |
| What is deliberately not built | `docs/LIMITATIONS.md`; the DEFERRED list in the delta report |

## 6. What this is not (disclosed)

No live Mind is called in any rehearsal; the proposer is a stub over settled
outcomes; there is no search, no config-file loader, no multi-process
runtime, no notification centre, no command palette. The Sample workspace is
labelled SAMPLE in the UI and in every seeded row's review rationale
(`seeder:continuum.sample.v1`) and is fully retractable.
