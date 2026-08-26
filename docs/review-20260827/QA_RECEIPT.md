# Continuum Studio QA receipt — 2026-08-27

## Verdict boundary

- Programmatic source, API, redaction, contrast, keyboard-contract, asset, and deterministic dev-lane checks: verified in the scopes below.
- Browser-rendered visual hierarchy, responsive overflow, clipped zh-Hans line-height, real keyboard traversal, screenshot leak scan, and axe-core: **not performed**.
- Reason: the authorized Chrome path returned `ERR_BLOCKED_BY_CLIENT` for `http://127.0.0.1:8899/studio/`; the in-app browser path was unavailable. Standalone browser automation was not substituted for the authorized browser path.
- Consequence: K4 axe, K5 screenshot leak scan, K6 rendered matrix, K7 screenshot hierarchy, and the visual portion of J1–J10 remain `VALIDATION_INCOMPLETE`.

## Verified dev-lane facts

- Binding: `127.0.0.1:8899` only.
- Data: `.agent-tmp/studio-20260827/` scratch SQLite pair only.
- Environment: sanitized with `env -i`; no Mind ID, Broker socket, or positive paid-attempt cap inherited.
- Mode: `demo`.
- Preflight: 5/5.
- Paid-attempt cap: 0.
- Fixture projections read through Studio's `api.js`: 3 cards, 8 memories, 2 settled tasks, 2 results.
- Primary ViewModel leak flags for `/Users/`, `wsp_`, `usr_`, `ctm-`, `scr_`, `acn_`, and balance-like decimals: all false.
- This leak result covers mapped primary-surface data, not screenshot DOM text.

## Verified accessibility and interaction contracts

- Light and dark body, secondary, and primary-button text pairs: at least 4.5:1 by deterministic sRGB calculation.
- Waiting, recovering, settled, and refused chips: at least 3:1 on their 12% tints.
- Live mode strip retains amber tint but uses body-safe `--ink` prose.
- `:focus-visible`: 2px `--thread`, 2px offset.
- Reduced motion: animation and transition disabled.
- Narrow controls: at least 44×44px at the 900px breakpoint.
- Airlock: click or Command-Enter only; plain Enter cannot confirm.
- Sheet and drawer: modal semantics, focus trap, Escape close, focus return contracts present.
- Timeline narrative/elapsed repaint interval: 500ms.
- `aria-live="polite"`: main transitions and announcer.

These are source and unit-contract checks. Without a rendered browser run they are not a substitute for assistive-technology or keyboard acceptance.

## Identity assets

- `cover-light.png`: 1920×1080, visually inspected.
- `cover-dark.png`: 1920×1080, visually inspected.
- SVG source and PNG dimension tests: passed.

## Commands represented by this receipt

```text
node --test tests/studio-video-kit.test.ts
node --test tests/studio-accessibility-qa.test.ts tests/studio-source-contract.test.ts tests/studio-interaction-contract.test.ts
corepack pnpm --filter @continuum/api exec vitest run test/api.test.ts
zsh -n docs/video-kit-20260827/render-video.sh
```

Final root, scene, identity, build, listener, and repository-bound checks belong to `NOON_REVIEW.md` and the final gate receipt.
