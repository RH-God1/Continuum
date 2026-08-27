# `bin/` — owner-run demo helpers

| path | purpose | external effect |
|---|---|---|
| `bin/demo-reset` | Return the SAMPLE lane on `127.0.0.1:${CONTINUUM_UP_PORT:-8899}` to its pre-flow state: stop the dev instance if it holds the port (refuses to kill anything else), rename `data/dev/up` aside (never delete), restart `node scripts/up.ts --no-open` detached and wait for `up_ready`. `--stop-only` skips the restart. | Loopback only; writes under `data/dev/` (gitignored); zero spend; the installed instance on 8787 is never touched |

Entry points: `corepack pnpm demo:reset` → `bin/demo-reset`; `corepack pnpm up` → `scripts/up.ts`.
Depends on: `scripts/up.ts`, `scripts/dev-instance-main.ts`, `scripts/sample-seed.ts`, `lsof`, `curl`.
Used by: `DEMO_FLOWS.md` (reset before every flow), the G2 browser QA rehearsal.
Generated content: none. Do not put project data here. Status: active (Phase G2 · H3).
