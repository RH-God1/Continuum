# Continuum — judge entry (Creative Minds Jam #1, Track 2 · Content repurposing across platforms)

> submitted pointer: annotated tag **`rc7.2-elevation`** (`984956f`; Phase H successor release: English SAMPLE fixture + deterministic presentation on top of the H0 two-session proof and the Track-02 story surfaces; supersedes `rc7.1-elevation` (`fda92e9`) and `rc7-elevation` (`140dc85`), both retained as history, `rc6-elevation` and `rc5.1-elevation`, which on branch `continuum/creative-continuity-rc1` — the newest gated tag (`rc5-elevation` = the same tree minus this clone-location note; it stays in place, never moved)
> status framing: **`PARTIALLY_COMPLETED`, disclosed** — every claim below maps to a file in this clone; nothing is asserted without its evidence
> canary status: the two-session live canary (a real Mind, two owner-confirmed sends) **executed on 2026-08-26 and is retired** — `DECISIONS.md` D-026, public evidence `docs/EVIDENCE_PACKET_PUBLIC_20260826.md`; the live instance has been frozen since (D-027)

## The 10-minute judge path

1. **Clone at the tag** (Node ≥ 24, `corepack` available; nothing else installed; no network calls beyond the package registry during install). **Clone under your home directory** (e.g. `~/continuum`), not under `/tmp`, `/private` or `$TMPDIR`: on macOS those resolve through symlinked prefixes and the Keychain Broker's build self-test refuses a non-canonical path, so `verify` would stop at `pnpm run build` (`docs/LIMITATIONS.md` #178; found in the Phase F clean-clone rehearsal, `docs/elevation-20260827/F-REHEARSAL.md`).
   ```bash
   cd ~ && git clone --branch rc7.2-elevation <repository-url> continuum && cd continuum
   ```
2. **Open the rendered evidence** — real headless-Chrome captures of every Studio surface, 64 cells × axe, plus journeys J1–J16 (J12–J16 are the Phase G2 flows: proposal declined → boundary, authorization, hard boundary on one lane, held confirmation, result provenance; relative paths; works from the clone, no server needed):
   [`docs/elevation-20260827/screens/index.html`](docs/elevation-20260827/screens/index.html) · machine ledger [`docs/elevation-20260827/screens/qa-ledger.json`](docs/elevation-20260827/screens/qa-ledger.json)
3. **Run the gate yourself** (structure, independence boundary, types, every suite, smoke; one PASS/FAIL line at the end; ~2–3 min):
   ```bash
   corepack pnpm install
   corepack pnpm verify
   ```
   A fresh clone runs everything except producing desktop-build evidence for a live identity it does not have, and says so machine-readably instead of pretending.
4. **Run the three scenes** (zero Minds-side cost; in-process deterministic engine, disclosed in every receipt as `zeroSpend: true`):
   ```bash
   corepack pnpm -r --workspace-concurrency=1 build
   corepack pnpm demo:scene1     # continuity: seed → airlock → confirm → settle → dependent card opens itself → correction → FULL STOP → restart → confirm → result + receipt → ancestry
   corepack pnpm demo:scene2     # autonomy: standing authorization → clock-fired prepare through the gate → human confirm → a refused follow-up → restart
   ```
   (Scene 3, one-command ancestry, needs a running instance: see [`README.md`](README.md) quickstart.)
5. **One command to an interactive Today** (Phase G2 · A1; builds once on first run, then ≈1 s; zero spend; the SAMPLE workspace is labelled and every seeded row is retractable):
   ```bash
   corepack pnpm up          # http://127.0.0.1:8899/ — Today with a settled task, a correction with a consequence, one pending proposal
   bin/demo-reset            # back to the pre-flow state between the four flows in DEMO_FLOWS.md
   ```
   What to look at, by judging dimension: [`CAPABILITIES.md`](CAPABILITIES.md). The four scripted flows: [`DEMO_FLOWS.md`](DEMO_FLOWS.md). Delta since the 17:00 report: [`docs/elevation-20260827/G2-DELTA-REPORT.md`](docs/elevation-20260827/G2-DELTA-REPORT.md).
6. **Read the claims with their evidence**: [`ELEVATION_REPORT.md`](ELEVATION_REPORT.md) §2 (per-item commit → tests → screenshots), [`README.md`](README.md) "The three requirements, demonstrated", [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Positioning (Phase H · Track 02, locked by the S0 probe — `docs/phase-h/INTERIM_CHECKPOINT.md` §4)

**Never reconstruct your creative state.** Continuum preserves creator decisions across repurposing sessions, so every new platform adaptation begins with the lessons of the previous one. Minds provides the persistent agent; Continuum turns persistence into trustworthy, creator-controlled behavioral change — and can prove the behavior changed. Every claim in this file maps to an artifact: the two-session proof is `docs/phase-h/h0/attempt-4/h0-evidence.json` and the gate test `apps/api/test/continuity-session-boundary.test.ts`; the cross-platform shape (LinkedIn → X thread → newsletter under one brand-level constraint) is the S0 probe in the same evidence file.

## What Continuum is (one paragraph)

For a creator working with a persistent Mind (Minds by Animoca Brands), Continuum is **the memory the Mind cannot own**: an append-only local SQLite authority with a repository-external journal anchor holds the creator's style, hard rules, rejected phrasings, project facts and open platform tasks; the Mind only drafts; every outbound call carries an exact, human-confirmed manifest of which memories leave the machine (versions + hashes); a follow-up task opens itself by derivation when its dependency settles and — under a one-time standing authorization — is **prepared** autonomously at the derived due time and stopped at the human confirmation; anything a declared rule forbids is refused with the rule named. Close the page, kill the process, restart: tasks, boundaries, pending confirmations and follow-ups are still there.

## Tier claim (R3 §11 tiers, stated exactly)

- **FLOOR — met with live evidence:** working product; real Mind executed in the core path (2026-08-26 canary, two owner-confirmed sends, both settled via GET-only recovery); cross-session persistence proofs (scene 1 full stop → restart; E2.3 pending-confirmation survival, [`docs/elevation-20260827/E2.3-DURABLE-CHALLENGES.md`](docs/elevation-20260827/E2.3-DURABLE-CHALLENGES.md)); repository + technical documentation; runnable scene commands; gate-verified tag.
- **TARGET — met on the deterministic engine, not live:** the W4 A11-shaped slice (visible pending task, clock-fired autonomous prepare through the gate, confirm-as-governance-beat, one refusal) is executed by `demo:scene2` and unit/API tests; it has **not** been exercised with a real Mind. We claim TARGET-as-demonstrated-deterministically, not TARGET-live.
- **Video:** required by the jam (1.5–2 min). Status at tag time: see the Phase F report row "video" — recorded/uploaded only by the owner.

## Open decisions carried as *recommendation, unruled* (not promoted)

| # | topic | current default | recommendation (unruled) |
|---|---|---|---|
| MD-5 | 8.6 MB of PNG evidence in-repo | kept in `docs/elevation-20260827/screens/` | keep for the jam |
| MD-6 | `CONTINUUM_FOLLOWUP_SCAN_SCOPE` on the installed instance | unset → default workspace only | leave unset |
| MD-7 | browser notifications on camera | OFF by default; bell visible | leave off; mention in caption |
| MD-8 | where durable confirmation challenges live | sibling append-only SQLite file next to the authority DB | keep the sibling file |

Ruled (Phase F, `docs/elevation-20260827/MOON_DECISIONS.md`): MD-1 → option (b) *"Flip: `/` serves Studio, add an "Advanced → Console" link in Studio's Help sheet and keep `/index.html` reachable."* — ruled, **not yet implemented** (Console is still the default entry in this tag); MD-2 → the proposal-autonomy design is approved as written, **no proposal code exists** (E2.1/E2.2 not started by owner order); MD-4 → this tag.

## What is not claimed

Production deployment, notarized signing, independent review (`independent_review: not_performed`), live Waiting/Recovering rendering, OS-level notification delivery, assistive-technology acceptance, and any autonomy of spend — the design claim is autonomy of *initiative*, never of spend. Known limitations: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Where things are

| need | file |
|---|---|
| architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · invariants [`docs/INVARIANTS.md`](docs/INVARIANTS.md) |
| Minds protocol and the one paid path | [`docs/MINDS_PROTOCOL.md`](docs/MINDS_PROTOCOL.md) |
| Phase E evidence (per item, with tests and screenshots) | [`docs/elevation-20260827/README.md`](docs/elevation-20260827/README.md) |
| decision ledger | [`DECISIONS.md`](DECISIONS.md) · Phase E/F rulings [`docs/elevation-20260827/MOON_DECISIONS.md`](docs/elevation-20260827/MOON_DECISIONS.md) |
| jam requirements as captured from the live page | [`docs/elevation-20260827/F-STATE-PROBE.md`](docs/elevation-20260827/F-STATE-PROBE.md) · [`docs/elevation-20260827/submission/`](docs/elevation-20260827/submission/) |
| roadmap | [`docs/ELEVATION_ROADMAP.md`](docs/ELEVATION_ROADMAP.md) |
| Phase G2 — capabilities by judging dimension · demo flows · delta report | [`CAPABILITIES.md`](CAPABILITIES.md) · [`DEMO_FLOWS.md`](DEMO_FLOWS.md) · [`docs/elevation-20260827/G2-DELTA-REPORT.md`](docs/elevation-20260827/G2-DELTA-REPORT.md) |
| Phase G2 — invariants INV-1…INV-5 and their executable rehearsals | [`docs/INVARIANTS.md`](docs/INVARIANTS.md) §81–85 · `apps/api/test/continuity-core-story.test.ts` |
