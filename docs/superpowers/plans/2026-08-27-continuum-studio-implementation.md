# Continuum Studio implementation plan

> Spec: [`../specs/2026-08-27-continuum-studio-design.md`](../specs/2026-08-27-continuum-studio-design.md)  
> Owner work order: `CONTINUUM STUDIO — DESIGN + BUILD SPEC v1 — Moon, 2026-08-27 (~03:00)`

## Fixed execution rules

- Work in the authorized current branch; do not create a worktree.
- Keep Moon's staged `BACKUP_MANIFEST.md` byte-identical and exclude it from
  every commit.
- Never invoke Minds or Broker effects and never open `data/live`.
- Use only the scratch stub lane on `127.0.0.1:8899` for interactive testing.
- Write a failing test before every behavior change.
- Commit in bounded slices and run the narrowest relevant test after each slice.
- Regenerate `docs/STATUS.md` at final HEAD. Because the owner edit keeps the
  tree dirty, verify the exact current-HEAD dirty receipt rather than mutating
  owner state to manufacture a clean landing projection.

## Task 0: preserve and prove the baseline

**Evidence:** Git tag, root gate transcript, listener check, cap counters.

1. Confirm branch, HEAD, tree, staged paths, and owner-file hash.
2. Create annotated tag `pre-studio` at the original HEAD.
3. Record listeners on 8787 and 8899 and paid counters.
4. Refresh the status receipt without including the owner file.
5. Run the full root gate and retain exact counts.

Acceptance: baseline root gate passes; no live/dev listener; paid counters are
zero; owner file is unchanged.

## Task 1: truth pass

**Files:**

- Modify `README.md`.
- Modify `docs/SUBMISSION_STAGING.md`.
- Modify public submission/video copy that makes the superseded autonomy claim.
- Preserve five `PENDING_MOON_SIGNATURE` fields in `docs/JAM-RULES.md`.
- Add targeted text assertions to a root test or documentation check.

Steps:

1. Add a failing assertion for the stale canary sentence and canonical autonomy
   wording.
2. Replace README line 81 with the verified canary status and explicit limits.
3. Use the exact autonomy sentence everywhere a public packet describes the
   workflow.
4. Fill submission fields derivable from repository facts; leave identity,
   contact, repository URL, and final video URL for Moon.
5. Verify exactly five signature placeholders remain.

Acceptance: public copy is evidence-bounded, canonical wording is consistent,
and no Moon-only field is invented.

## Task 2: server validator contract

**Files:**

- Create `packages/controller/src/platform-validators.ts`.
- Modify `packages/controller/src/index.ts`.
- Modify `packages/controller/src/minds-task-preparation.ts`.
- Create `packages/controller/test/platform-validators.test.ts`.
- Modify preparation tests.

Steps:

1. Write table/property tests for every LinkedIn and X rule, deterministic row
   order, unknown-platform refusal, and mutation of every contract field.
2. Implement pure `validateCreationPlatformContract()` returning immutable
   `{id, ok, detail}` rows.
3. Add rows to the preparation presentation after the presentation is derived,
   without touching alias construction or effect counters.
4. Prove failed validators prevent confirmation server-side at the existing
   confirmation boundary; do not rely on UI disablement.
5. Run controller and API preparation suites.

Acceptance: server is the only validator authority; all failure rows block the
effect path before any Broker call; frozen aliases and ledger schemas are
unchanged.

## Task 3: settlement selection

**Files:**

- Modify `packages/controller/src/creator-cards.ts`.
- Modify `packages/controller/test/creator-cards.test.ts`.

Steps:

1. Add failing tests for a referenced superseding result, latest fallback,
   deterministic tie-breaking, and single-settlement compatibility.
2. Select a successful task-linked simulation first; otherwise select the
   latest simulation for the scope.
3. Keep dependency advancement and provenance shapes unchanged.
4. Run creator-card, demo-scene, and root scene tests.

Acceptance: historical single-settlement output is byte-identical; no scene
behavior or schema changes.

## Task 4: Studio foundation

**Files:**

- Create `apps/web/studio/index.html`.
- Create `apps/web/studio/styles/{tokens,base,components}.css`.
- Create `apps/web/studio/i18n/{en,zh-Hans}.json`.
- Create `apps/web/studio/js/{main,api,redact,store,i18n,format,dom}.js`.
- Create `apps/web/studio/js/domain/{platform-validators,state-display}.js`.
- Create foundation root tests and `scripts/check-studio-i18n.ts`.

Steps:

1. Write failing tests for locale parity, complete-sentence interpolation,
   locale persistence, state coverage, redaction, store subscription, and no
   client-side validator authority.
2. Put every exact visual token in `tokens.css`; implement reset, semantic
   typography, focus ring, reduced motion, and width primitives.
3. Implement native locale loading, `t(key, params)`, Intl time/number helpers,
   persisted locale/theme/tab state, and hash routing.
4. Implement the display redaction boundary and DTO-to-view-model mapping.
5. Implement a single observable store; pause polling when hidden.
6. Run Node tests plus source heuristics for file size, server-string
   `innerHTML`, and hardcoded view/component strings.

Acceptance: foundation is dependency-free at runtime, localized, display-safe,
and testable without a browser.

## Task 5: static Studio serving and Console entry

**Files:**

- Modify `apps/api/src/server.ts` and API tests.
- Modify only the permitted theme persistence and one Studio link in
  `apps/web/index.html`.

Steps:

1. Add failing API tests for Studio index/assets, correct content types, 404,
   path traversal rejection, and CSP compatibility.
2. Add a fixed-root, allowlisted read-only Studio asset route.
3. Add the single Console link and persist Console theme without other markup
   or behavior changes.
4. Verify the exact Console diff is within A3.

Acceptance: modules load from same origin; no arbitrary filesystem reads; the
Console remains default.

## Task 6: MUST screens

**Files:**

- Create component modules for chip, card, button, sheet, drawer, timeline,
  checks, toast, and empty states.
- Create views for working, airlock, preflight, and today.
- Add screen-state DOM tests and browser journey fixtures.

Steps:

1. Build Working first: narrative ladder, absolute and live elapsed time,
   supervised long-wait copy, pulse, and `aria-live` transitions.
2. Build Airlock: exact as-sent payload, server validator rows, disabled failed
   confirmation, exact consequence string, focus trap, no autofocus, and
   click/Command-Enter-only confirmation.
3. Build Preflight and the persistent DEMO/LIVE truth strip from existing
   status projections without performing setup or spend.
4. Build Today with at most five dependency-derived cards and one primary action
   per card.
5. Seed the scratch dev lane and execute journeys J1-J4 and J6-J8 continuously.

Acceptance: J2 uses at most six user actions; async states become narrative with
elapsed time within 500 ms; no bare spinner/token is visible.

## Task 7: SHOULD screens

**Files:**

- Create views for memory, result, proof drawer, and help.
- Wire to existing memory/task/simulation projections.

Steps:

1. Build provenance-led memory cards and project/lane filtering.
2. Build result and Credits & lineage using only real lineage edges.
3. Build the proof drawer with Receipt/Journal/Anchor/Raw tabs, truncated visible
   evidence, deliberate copy, focus trap, and focus return.
4. Build exactly five localized Help questions and answers.
5. Add localized, polite-live toasts.

Acceptance: J5 and J9 pass; raw internals appear only behind proof disclosure;
every empty screen teaches in place.

## Task 8: continuity evidence and video kit

**Files:**

- Create light/dark SVG marks and wordmarks under `apps/web/studio/assets/`.
- Create light/dark 1920x1080 cover SVGs.
- Create English/zh-Hans scripts, SRT files, and an ffmpeg scaffold under
  `docs/video-kit-20260827/`.
- Create/update `NOON_REVIEW.md`.

Steps:

1. Read retained canary evidence without mutation; compare redacted alias and
   native-conversation metadata for Sessions A/B.
2. State only what exact retained evidence proves. If conversation continuity
   is unproven, use governed-continuity wording.
3. Draw the two-node continuous-thread vector mark and render both cover themes.
4. Write a 90-120 second single-story script in both languages and matching
   subtitles; keep the canonical autonomy sentence.
5. Add an ffmpeg command scaffold that consumes explicit, replaceable captures.

Acceptance: no private identifier/value leaks into public artifacts; no live
calls or evidence mutations occur.

## Task 9: browser QA

**Files:**

- Add development-only browser QA dependencies if needed; zero runtime deps.
- Create `tests/studio-browser/` harness and fixtures.
- Generate `docs/review-20260827/` screenshots and contact sheet.

Steps:

1. Start only the scratch stub lane on 8899 and verify its identity/mode.
2. Run journeys J1-J10, including delayed recovery, refusal, persistence,
   keyboard-only J2, proof drawer, 900px, and 390px.
3. Inject axe-core and require zero serious/critical findings for every state.
4. Capture every required screen x theme x locale x 1280/390 matrix.
5. Scan captured DOM text and primary screenshots for all forbidden identifiers,
   paths, and balance-like decimals.
6. Verify contrast pairs and record the hierarchy checklist per screen.

Acceptance: the owner-defined matrix is complete with no overflow, clipped
Chinese, serious/critical accessibility issue, or leak finding.

## Task 10: final binding gate

**Files:**

- Finalize `NOON_REVIEW.md`, `FILE_REGISTRY.md`, `PROJECT_STRUCTURE.md`, and
  generated `docs/STATUS.md`.

Steps:

1. Run scenes 1-3 and the full suite.
2. Stop only the dev-lane process and verify no 8787/8899 listeners.
3. Revert a red SHOULD slice rather than ship it half-rendered; never revert the
   owner file.
4. Run `status:generate`, desktop build, and final-HEAD verification.
5. Commit receipts while explicitly excluding `BACKUP_MANIFEST.md`.
6. Tag `rc5-studio` at the verified final HEAD and refresh the Git bundle at the
   existing configured external path.
7. Record shipped/cut lines, evidence findings, screenshot index, Part L
   answers, decisions for Moon, exact commands/counts, and residual risks.

Acceptance: final HEAD and tag are bound to passing evidence; frozen-surface
diff audit passes; owner file hash and stage remain unchanged; no listener or
paid effect remains.

