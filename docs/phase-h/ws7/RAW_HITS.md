# WS-7 — raw scanner hits awaiting owner adjudication

> scanned at 2026-08-27T16:05:28.892Z · HEAD `1c604b3` (rc6-elevation) · tree files scanned 582 · reachable history blobs scanned 1783 · rules: aws_access_key, openai_style_key, slack_token, github_token, google_api_key, private_key_block, jwt, bearer_literal, assignment_secret, env_line_secret, high_entropy_hex64
> Scanner: `scratchpad/ws7-scan.mjs` (regex + entropy, read-only; no gitleaks/trufflehog on this machine). **No verdict is implied** — every row needs Moon's adjudication ∈ {TRUE_SECRET, FIXTURE, FALSE_POSITIVE}. Previews show only the first 6 and last 4 characters.
> `history_secret_verdict` and `tree_secret_verdict` are reported separately below and both stay OPEN until adjudicated.

| # | where | rule | path | blob | line | preview | len | entropy | owner verdict |
|---|---|---|---|---|---|---|---|---|---|
| 1 | tree | `assignment_secret` | `apps/desktop/launcher-template.zsh` | `—` | 264 | `token=…|*}"` | 30 | 4.24 | ⟦MOON⟧ |
| 2 | tree | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `—` | 96 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 3 | tree | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `—` | 97 | `eyJmaW…ffff` | 38 | 3.27 | ⟦MOON⟧ |
| 4 | tree | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `—` | 411 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 5 | tree | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `—` | 1699 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 6 | tree | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `—` | 1702 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 7 | tree | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `—` | 2895 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 8 | tree | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `—` | 2901 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 9 | tree | `assignment_secret` | `packages/bazaar-trust-lens/test/public-client.test.ts` | `—` | 198 | `secret…ail'` | 35 | 3.86 | ⟦MOON⟧ |
| 10 | tree | `assignment_secret` | `packages/controller/test/minds-task-coordinator.test.ts` | `—` | 53 | `TOKEN …005'` | 46 | 2.2 | ⟦MOON⟧ |
| 11 | tree | `openai_style_key` | `packages/minds-adapter/test/http-client.test.ts` | `—` | 201 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 12 | tree | `assignment_secret` | `tests/minds-task-cli.test.ts` | `—` | 14 | `TOKEN …ory'` | 53 | 4.31 | ⟦MOON⟧ |
| 13 | history | `assignment_secret` | `apps/desktop/launcher-template.zsh` | `a9a3ef03e0c3` | 264 | `token=…|*}"` | 30 | 4.24 | ⟦MOON⟧ |
| 14 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `13ae8b8f92df` | 96 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 15 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `13ae8b8f92df` | 97 | `eyJmaW…ffff` | 38 | 3.27 | ⟦MOON⟧ |
| 16 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `13ae8b8f92df` | 411 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 17 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `12be12d296f0` | 1699 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 18 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `12be12d296f0` | 1702 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 19 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `12be12d296f0` | 2895 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 20 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `12be12d296f0` | 2901 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 21 | history | `assignment_secret` | `packages/bazaar-trust-lens/test/public-client.test.ts` | `b618d2a3a6de` | 198 | `secret…ail'` | 35 | 3.86 | ⟦MOON⟧ |
| 22 | history | `assignment_secret` | `packages/controller/test/minds-task-coordinator.test.ts` | `2b5066f8066f` | 53 | `TOKEN …005'` | 46 | 2.2 | ⟦MOON⟧ |
| 23 | history | `openai_style_key` | `packages/minds-adapter/test/http-client.test.ts` | `364445955741` | 201 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 24 | history | `assignment_secret` | `tests/minds-task-cli.test.ts` | `9ca5923100e8` | 14 | `TOKEN …ory'` | 53 | 4.31 | ⟦MOON⟧ |
| 25 | history | `assignment_secret` | `packages/controller/test/minds-task-coordinator.test.ts` | `ba47647859b1` | 53 | `TOKEN …005'` | 46 | 2.2 | ⟦MOON⟧ |
| 26 | history | `assignment_secret` | `apps/desktop/launcher-template.zsh` | `c67305d1ead8` | 264 | `token=…|*}"` | 30 | 4.24 | ⟦MOON⟧ |
| 27 | history | `assignment_secret` | `apps/desktop/launcher-template.zsh` | `3e40befb8114` | 257 | `token=…|*}"` | 30 | 4.24 | ⟦MOON⟧ |
| 28 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `03e5003a8448` | 96 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 29 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `03e5003a8448` | 97 | `eyJmaW…ffff` | 38 | 3.27 | ⟦MOON⟧ |
| 30 | history | `jwt` | `apps/secret-broker/test/secret-broker-client.test.ts` | `03e5003a8448` | 444 | `eyJhbG…sR8U` | 92 | 5.25 | ⟦MOON⟧ |
| 31 | history | `openai_style_key` | `packages/minds-adapter/test/http-client.test.ts` | `357b90ee4afe` | 201 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 32 | history | `openai_style_key` | `packages/minds-adapter/test/http-client.test.ts` | `3d9eb0e7f645` | 201 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 33 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `961cb227acfa` | 1692 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 34 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `961cb227acfa` | 1695 | `sk-liv…REAM` | 36 | 4.19 | ⟦MOON⟧ |
| 35 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `961cb227acfa` | 2888 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |
| 36 | history | `openai_style_key` | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `961cb227acfa` | 2894 | `sk-liv…fXYZ` | 33 | 4.8 | ⟦MOON⟧ |

## Executor notes (`[AGENT INFERENCE]`, not verdicts)

- `assignment_secret` rows are test fixtures / launcher template strings (`password="…"`-shaped literals in test files and the desktop launcher template).
- `jwt` rows sit in `apps/secret-broker/test/secret-broker-client.test.ts` — synthetic tokens used to test the Broker client.
- `openai_style_key` rows are `sk-live-…`-shaped placeholders in `packages/minds-adapter/test/http-client.test.ts` and quotations of those fixtures inside `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` (the audit that discussed them).
- Nothing matched `aws_access_key`, `slack_token`, `github_token`, `google_api_key`, `private_key_block`, `bearer_literal`, or `env_line_secret` in the tree or in any reachable blob.
- The scan did not cover binary blobs (PNG/WebM/SQLite/bundles) or blobs > 4 MB; `data/` and `.agent-tmp/` are git-ignored and were never in scope.

| verdict | status |
|---|---|
| `tree_secret_verdict` | OPEN — 12 raw hits above (all fixture-shaped per the notes) |
| `history_secret_verdict` | OPEN — 24 raw hits above, same three fixture families across older blobs |
