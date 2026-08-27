# E1.1 + E1.2 — the experience system, completed and rendered

> phase: CONTINUUM ELEVATION — PHASE E (Moon, 2026-08-27)
> items: E1.1 (restore SHOULD surfaces from `7de3b7f` and finish to spec), E1.2 (notifications)
> commits: `5f00619` (pure revert-of-revert of `d92aa5c`), `6644cf3` (finish + fixes + notifications + discard route), evidence commit (harness, screens, this report)
> rails: no paid call · cap untouched · installed API never started or stopped · dev lane `127.0.0.1:8899` stub-only · alias / one-send / ledger schemas / cap default untouched · `BACKUP_MANIFEST.md` staged-untouched (index blob `974930dc…`)
> status: `OPERABLE` on the stub lane with browser evidence; `independent_review: not_performed`

## 1. What shipped

### E1.1 — SHOULD surfaces restored and finished

`5f00619` restores the 22 paths cut by the must-only cutoff byte-identical to `788209d` (`git revert` of `d92aa5c`, committed by pathspec so Moon's staged manifest row was never part of a commit). `6644cf3` then finishes them:

| surface | spec line | what is on screen now |
|---|---|---|
| MEMORY | provenance chips · "why retained" · project/lane filter | four provenance chips per statement — source event (truncated proof value), time, kind (memory type), lane; a lane filter that offers `Project-wide` for project-scoped memories instead of inventing a lane from the last path segment; a "Why retained" disclosure with the epistemic reason plus `Version N, retained since …` and the append-only sentence; a `Showing n of m` count |
| RESULT / CREDITS | verbatim "as sent" · thread lineage · no dead-end | `Credits & lineage` sheet: Mind draft, the confirmed request rendered verbatim from the durable preparation (`canonicalProviderRequest.privateInput`, display-redacted), sent-at time, receipt button, and the five-node lineage `Source → Memory used (n) → Mind draft → Your confirmation → Receipt`. A settled card on **Today** now opens this sheet directly (previously it only navigated to Working); Working keeps `View result & credits` + `Open proof` |
| PROOF DRAWER | "Nothing here can be rewritten — including by us" | promise line on top of the drawer; Receipt / Journal / Anchor / Raw tabs; truncated visible values; a deliberate copy action; the full value never enters visible DOM text (J9) |
| HELP | five questions | exactly five localized Q/A pairs |
| TOASTS | — | polite toast region; copy success/failure toasts (E1.1) and transition toasts (E1.2) |

Browser findings fixed in the same commit (all found by the real render, none by static checks):

- light-theme state chips and the line tint measured under 4.5:1 (`--settled` 4.33:1, `--waiting` 4.17:1, `--ink2` on the strip/nav tint 4.49:1) → `--waiting #875a00`, `--recovering #095cae`, `--settled #166f31`, `--line-tint` α 0.04 → 0.03; the owner-pinned tokens (`bg/surface/ink/ink2/thread`, both themes) are untouched and still pinned by `tests/studio-source-contract.test.ts`;
- upcoming timeline steps were dimmed with `opacity: .48`, which drove their text to 2.5–4.4:1 in dark → de-emphasis by colour tokens only;
- the verbatim `<pre>` blocks (airlock, result) and proof values scrolled without being focusable → `tabindex=0`, `role=region`, labelled;
- the refusal sheet's quiet action sat on the refused tint (4.4:1) → surface ground;
- refusal copy rendered a doubled period;
- the memory-card heading squeezed the protected chip on phones → stacked under 500 px; the preflight pill was hidden under 520 px, which made the "five lines of truth" unreachable on a phone → kept visible.

A product dead-end the render exposed, fixed additively: every cancelled airlock left its server-side confirmation challenge alive until the 10-minute TTL, and the challenge table has a per-workspace capacity, so a creator who opened and closed the airlock a few times received `CONFIRMATION_CAPACITY_REACHED` (503). `POST /api/workspaces/:id/minds-tasks/discard` `{ requestId }` now releases one live challenge — zero authority writes, never a re-prepare, `not_live` for anything already confirmed/expired/unknown — and Studio's Cancel calls it. (`apps/api/src/minds-task-routes.ts`, `apps/api/test/minds-task-routes.test.ts` +3.)

### E1.2 — notifications

- `aria-live`: every task/card transition is announced through the polite live region and the polite toast region (`apps/web/studio/js/notifications.js`, `js/domain/notification-policy.js`); a reload replays nothing (transitions are detected only on items the previous snapshot already held).
- Browser Notification API: a bell in the shell, **`aria-pressed="false"` by default**, no stored preference until the owner presses it; permission is requested from that click handler and nowhere else (pinned by `tests/studio-notifications.test.ts`); a Notification fires only for `settled` or `refused` transitions **while the tab is hidden** (`shouldNotifyBrowser`); turning it off is one more press. No new dependencies (`package.json` `dependencies` is still `{}`; Studio loads nothing remote).

## 2. Tests (all executed in this checkout)

| suite | command | result |
|---|---|---|
| Studio root tests | `node --test tests/studio-*.test.ts` | 53/53 (foundation, API boundary incl. discard, console entry, interaction contract, source contract, truth copy, accessibility incl. the new 4.5:1 tint/chip checks, notifications, elevation evidence) |
| i18n parity | `node scripts/check-studio-i18n.ts` | 213/213 keys, en ↔ zh-Hans |
| API routes | `cd apps/api && npx vitest run test/minds-task-routes.test.ts` | 13/13 (3 new for `discard`) |
| tools typecheck | `corepack pnpm typecheck:tools` | exit 0 (covers `scripts/studio-browser-qa.ts`) |

## 3. Browser evidence — J1–J11 + axe + 64-cell matrix (real captures)

Harness: `scripts/studio-browser-qa.ts` — Google Chrome 151.0.7922.174 (`/Applications/Google Chrome.app`), `--headless=new`, driven over the DevTools protocol with Node's built-in `WebSocket`/`fetch`; **no npm dependency added**. axe-core 4.13.0 (`axe.min.js` sha256 `c24f097bd2f451d4f933e8bc7d8d539f8672a2ebcb5cc9f9f3eec8ca9470a0c1`, tarball integrity identical to the npm registry's `sha512-UzGt8z…`) was fetched into the session scratchpad and injected into the page at QA time only; it is not part of the product or the repository.

Dev lane: `scripts/dev-instance-main.ts --port 8899 --followup-grace-ms 3000 --followup-poll-ms 300`, `env -i`, data root under the OS temp dir (`$TMPDIR/continuum-elevation-20260827/devlane-6/`, the repository's allowed dev root, chosen so `.agent-tmp` stays byte-stable for the root gate), `studioMode: demo`, preflight 5/5, stub policy value 8 (fixed in the script; no paid transport in the process), seeded with `scripts/creator-demo-seed.ts --port 8899 --with-followups`. Each run performs **two simulated confirmations** inside the stub lane (LinkedIn via keyboard in J2, X thread in J7 so the declared constraint refuses the newsletter follow-up); the installed API on 8787 was never started (0 listeners before, during and after).

Final run (`screens/qa-ledger.json` → `meta.startedAt/finishedAt`; exit 0):

| journey | observed |
|---|---|
| J1 first open (Today) | 3 cards, 3 primary actions, 1 ready |
| J2 keyboard-only confirm | 1 Tab reaches the ready card, Enter opens the airlock, 5 server checks pass, **plain Enter on Confirm keeps the sheet open**, Command-Enter confirms — 4 key actions |
| J3 Working narrative | current-step chip observed: `Settled` (the stub engine settles inside the first poll; the Waiting/Recovering **live** state was not observed on this lane — the dark `working` cells show the ladder with the unproven recovery edge hollow) |
| J4 settlement | settled; recovery edge not drawn (the projection did not prove it) |
| J5 Memory | 8 memories, 32 provenance chips, 8 why-retained blocks, lane filter 5 options → 5 shown for `Project-wide` |
| J6 Result from Today | settled card opens Credits & lineage: 5 nodes, verbatim as-sent present |
| J7 refusal | after the second stub confirm the newsletter card shows `Protected` and opens its decision record |
| J8 persistence | `#memory`, dark theme and zh-Hans survive a reload |
| J9 proof drawer | promise line present, 4 tabs, no full id in visible text, copy enabled |
| J10 help / preflight / widths | 5 help questions, 5 preflight rows, no horizontal overflow at 900 or 390 |
| J11 notifications | default `aria-pressed=false`, no stored preference; after a DevTools permission grant the bell reads `true`, `Notification.permission = granted`, the toast explains the hidden-tab rule; still `true` after reload; turned off again. OS-level delivery is not observable headless and is **not** claimed |

Matrix: 8 screens (today, working, airlock, preflight, memory, result, proof, help) × light/dark × en/zh-Hans × 1280/390 = **64/64 captured**; axe serious/critical **0/64**; forbidden-identifier leak scan on visible DOM text (`/Users/`, `wsp_`, `usr_`, `ctm-`, `scr_`, `acn_`, `req_`, full `mem_` ids, balance-like decimals) **0/64**; horizontal overflow **0/64**. Contact sheet: `screens/index.html`; the accountability test (`tests/studio-elevation-evidence.test.ts`) fails the root gate if any of these numbers regress or a PNG is missing, empty, or not a PNG.

## 4. Not claimed / not verified

- Live Waiting/Recovering states on a real Mind (only the stub lane rendered; the timeline model for those states is unit-tested, not browser-observed).
- Assistive-technology acceptance (VoiceOver etc.) and a human designer's visual review — the render is real, the judgement is still the agent's (`independent_review: not_performed`).
- OS-level notification delivery (headless); the permission gate and the toggle persistence are what J11 proves.
- The Memory "session" chip: the memory projection carries no session identifier, so no session is shown (the previous placeholder chip was removed rather than faked).
- `docs/review-20260827/index.html` (the noon 64-cell ledger, all `Not captured`) is left as the historical record of the blocked run; the elevation run is the current one.
