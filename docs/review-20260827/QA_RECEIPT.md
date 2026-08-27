# Continuum Studio QA receipt — 2026-08-27

## Verdict boundary

- Programmatic source, API, redaction, contrast, keyboard-contract, asset, and deterministic dev-lane checks: verified in the scopes below.
- Browser-rendered visual hierarchy, responsive overflow, clipped zh-Hans line-height, real keyboard traversal, screenshot leak scan, and axe-core: **not performed**.
- Reason: on the resumed 11:00 run, browser discovery exposed only the authorized Chrome extension path. It returned `ERR_BLOCKED_BY_CLIENT` for both `http://127.0.0.1:8899/studio/` and the equivalent `http://localhost:8899/studio/`, even though command-line probes received HTTP 200 from the same loopback service. No browser setting or extension policy was weakened, and standalone browser automation was not substituted.
- Consequence: K4 axe, K5 screenshot leak scan, K6 rendered matrix, K7 screenshot hierarchy, and the visual portion of J1–J10 remain `VALIDATION_INCOMPLETE`.
- Part M consequence: the 10:30 deadline had passed, so commit `d92aa5c` removed the J4 SHOULD implementation while preserving the later logo and 500ms MUST repaint fix. The shipped candidate is MUST-only.

## Verified dev-lane facts

- Binding: `127.0.0.1:8899` only.
- Data: `.agent-tmp/continuum-studio-v1-continue-20260827/` scratch SQLite pair only.
- Environment: sanitized with `env -i`; no Mind ID, Broker socket, or paid-attempt-cap environment value inherited.
- Mode: `demo`.
- Preflight: 5/5.
- Stub policy value: 8, fixed inside `scripts/dev-instance-main.ts`; this was not inherited or changed, and the process contains no Broker or paid transport (`zeroSpend: true`). The earlier receipt's value 0 was inaccurate.
- Fresh fixture before confirmation: 2 cards, 6 memories, 0 tasks.
- Studio `api.js` path: 5/5 server validators passed; one and only one simulated confirmation moved `authorized → settled_succeeded`; the dependent X card moved `waiting_on → ready`.
- Primary display-field leak flags for `/Users/`, `wsp_`, `usr_`, `ctm-`, `scr_`, `acn_`, and balance-like decimals: all false.
- Full IDs still exist in deliberate `proofValue.copy` fields below the display boundary. They were excluded from the primary-display assertion because they are not rendered there. Screenshot DOM text remains unverified.

## Verified accessibility and interaction contracts

- Light and dark body, secondary, and primary-button text pairs: at least 4.5:1 by deterministic sRGB calculation.
- Waiting, recovering, settled, and refused chips: at least 3:1 on their 12% tints.
- Live mode strip retains amber tint but uses body-safe `--ink` prose.
- `:focus-visible`: 2px `--thread`, 2px offset.
- Reduced motion: animation and transition disabled.
- Narrow controls: at least 44×44px at the 900px breakpoint.
- Airlock: click or Command-Enter only; plain Enter cannot confirm.
- Airlock sheet: modal semantics, focus trap, Escape close, focus return contracts present.
- Timeline narrative/elapsed repaint interval: 500ms.
- `aria-live="polite"`: main transitions and announcer.

These are source and unit-contract checks. Without a rendered browser run they are not a substitute for assistive-technology or keyboard acceptance.

## Identity assets

- `cover-light.png`: 1920×1080, visually inspected.
- `cover-dark.png`: 1920×1080, visually inspected.
- SVG source and PNG dimension tests: passed.

## Commands represented by this receipt

```text
node scripts/check-studio-i18n.ts
node --test tests/studio-foundation.test.ts tests/studio-api.test.ts tests/studio-console-entry.test.ts tests/studio-interaction-contract.test.ts tests/studio-source-contract.test.ts tests/studio-truth-copy.test.ts tests/studio-video-kit.test.ts tests/studio-accessibility-qa.test.ts
corepack pnpm --filter @continuum/controller test -- --runInBand
corepack pnpm --filter @continuum/api... --workspace-concurrency=1 build
node scripts/creator-demo-seed.ts --port 8899
node scripts/demo-scenes.ts 3 --base http://127.0.0.1:8899 --workspace wsp_00000000-0000-4000-8000-00000000d001 --latest
```

Final root, scene, identity, build, listener, and repository-bound checks belong to `NOON_REVIEW.md` and the final gate receipt.
