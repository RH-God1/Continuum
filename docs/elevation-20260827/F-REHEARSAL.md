# F-REHEARSAL — Phase F S3 clean-clone judge rehearsal (2026-08-27)

> Rule applied: "judge-path breakage = DEFECT; one minimal fix → re-gate → rc5.1 per the S2 freeze rule." Run 1 is recorded here verbatim; run 2 (at `rc5.1-elevation`, clone under the home directory) is recorded in the Phase F closing report and in `INDEPENDENT_SPOTCHECK.md` inside the scratch clone named there.

## Run 1 — tag `rc5-elevation` (commit `253e62b`), clone under the session scratchpad (`/private/tmp/claude-501/…/phaseF/judge-clone/continuum`)

| step | observed |
|---|---|
| `git clone --branch rc5-elevation …` | HEAD `253e62b`, `git describe --tags --exact-match` → `rc5-elevation` |
| README-only navigation | every relative link in `README_SUBMISSION.md` resolves in the clone (15/15: `DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/ELEVATION_ROADMAP.md`, `docs/elevation-20260827/{E2.3-DURABLE-CHALLENGES,F-STATE-PROBE,MOON_DECISIONS,README}.md`, `screens/index.html`, `screens/qa-ledger.json`, `submission/`, `docs/INVARIANTS.md`, `docs/LIMITATIONS.md`, `docs/MINDS_PROTOCOL.md`, `ELEVATION_REPORT.md`, `README.md`) |
| contact sheet via `file://` in headless Chrome | renders; 64 `<img>` references, **0 missing** on disk; screenshot `submission/judge-contact-sheet-rc5-file-url.png` (relative paths survive the clone) |
| `corepack pnpm install` | exit 0 |
| `corepack pnpm verify` (exactly as the judge path states) | **FAIL** — `check_step_failed` at `pnpm run build`: `scripts/build-secret-broker.ts` → `continuum-keychain-acl --self-test` exited 1 (no output); everything before it passed (structure 639 paths, registry projection current, recovery assets verified, boundary, i18n 213/213, Broker binary self-test `self_test_passed`); `identityConsistency` PASS with "no build evidence in this checkout (fresh clone state)" |

### DEFECT-01 — root cause (probed, not inferred)

The ACL manager's self-test calls `validateTrustedApplicationPath(argv[0])`, which requires `URL.resolvingSymlinksInPath().path == canonical path`. The identical binary (compiled once from `apps/secret-broker/native/KeychainACLManager.swift`) was executed at three locations:

| location | `--self-test` |
|---|---|
| `/Users/r/Documents/ChatGPT/continuum-export-staging/acl-probe/` | `{"outcome":"self_test_passed","secretDataRead":false}` exit 0 |
| `/private/tmp/claude-501/…/scratchpad/phaseF/acl-probe/` | exit 1 |
| `$TMPDIR` = `/var/folders/…/T/acl-probe/` | exit 1 |

So any clone under `/tmp`, `/private` or `$TMPDIR` on macOS fails `verify` at the Broker build step; a clone under the home directory passes (the canonical checkout's gate is green at the same commit). Recorded as `docs/LIMITATIONS.md` #178.

### The one minimal fix (docs scope)

- `README_SUBMISSION.md` step 1 and `README.md` "Verify it yourself": clone under the home directory, with the reason and the limitation number.
- `README_SUBMISSION.md` pointer → `rc5.1-elevation` (the newest gated tag); `rc5-elevation` stays in place, never moved.
- No code change: relaxing the trusted-application path check touches the Keychain ACL trust boundary and is left for after the jam.

## Run 2 — tag `rc5.1-elevation`, clone under the home directory

Recorded in the Phase F closing report (rows "clean-clone judge path" and "3-claim trace") and in `INDEPENDENT_SPOTCHECK.md` inside the scratch clone `/Users/r/Documents/ChatGPT/continuum-export-staging/judge-rehearsal-rc5.1/continuum/` (post-tag freeze: not committed).
