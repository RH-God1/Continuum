# WS-7 — adjudication table (redacted by construction; C1.3)

> One row per raw hit (36). `shape` shows the length and at most the first/last two characters; rows the executor could not rule out as real show no characters. Verbatim values live only in the untracked owner sidecar `docs/phase-h/ws7/.local-raw-values.txt` (C1.4; deleted after the ruling). `commit` = the earliest commit whose tree contains the blob (… latest). **Proposed verdicts are the executor's; the owner rules at `R-H3-VERDICTS`.**

| id | tree/history | path | commit | family | shape | fixture rationale | proposed verdict |
|---|---|---|---|---|---|---|---|
| 1 | tree | `apps/desktop/launcher-template.zsh` | `HEAD (140dc85…/bbd87c0)` | `assignment_secret` | len 30; (no characters shown) | launcher template: a quoted string matched by the `password=`/`token=` regex — a shell variable/label, not a credential | **FALSE_POSITIVE** |
| 2 | tree | `apps/secret-broker/test/secret-broker-client.test.ts` | `HEAD (140dc85…/bbd87c0)` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 3 | tree | `apps/secret-broker/test/secret-broker-client.test.ts` | `HEAD (140dc85…/bbd87c0)` | `jwt` | len 38; `ey…ff` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 4 | tree | `apps/secret-broker/test/secret-broker-client.test.ts` | `HEAD (140dc85…/bbd87c0)` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 5 | tree | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `HEAD (140dc85…/bbd87c0)` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 6 | tree | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `HEAD (140dc85…/bbd87c0)` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 7 | tree | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `HEAD (140dc85…/bbd87c0)` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 8 | tree | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `HEAD (140dc85…/bbd87c0)` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 9 | tree | `packages/bazaar-trust-lens/test/public-client.test.ts` | `HEAD (140dc85…/bbd87c0)` | `assignment_secret` | len 35; `se…l'` | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 10 | tree | `packages/controller/test/minds-task-coordinator.test.ts` | `HEAD (140dc85…/bbd87c0)` | `assignment_secret` | len 46; `TO…5'` | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 11 | tree | `packages/minds-adapter/test/http-client.test.ts` | `HEAD (140dc85…/bbd87c0)` | `openai_style_key` | len 33; `sk…YZ` | sk-live-…-shaped placeholder in the adapter HTTP-client test (asserts key material never leaves the Broker) | **FIXTURE** |
| 12 | tree | `tests/minds-task-cli.test.ts` | `HEAD (140dc85…/bbd87c0)` | `assignment_secret` | len 53; (no characters shown) | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 13 | history | `apps/desktop/launcher-template.zsh` | `4bf0dd4` | `assignment_secret` | len 30; (no characters shown) | launcher template: a quoted string matched by the `password=`/`token=` regex — a shell variable/label, not a credential | **FALSE_POSITIVE** |
| 14 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `a3a1af8` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 15 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `a3a1af8` | `jwt` | len 38; `ey…ff` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 16 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `a3a1af8` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 17 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `250ba1a` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 18 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `250ba1a` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 19 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `250ba1a` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 20 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `250ba1a` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 21 | history | `packages/bazaar-trust-lens/test/public-client.test.ts` | `5d54723` | `assignment_secret` | len 35; `se…l'` | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 22 | history | `packages/controller/test/minds-task-coordinator.test.ts` | `a3a1af8 … e9700e8` | `assignment_secret` | len 46; `TO…5'` | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 23 | history | `packages/minds-adapter/test/http-client.test.ts` | `a3a1af8` | `openai_style_key` | len 33; `sk…YZ` | sk-live-…-shaped placeholder in the adapter HTTP-client test (asserts key material never leaves the Broker) | **FIXTURE** |
| 24 | history | `tests/minds-task-cli.test.ts` | `a3a1af8` | `assignment_secret` | len 53; (no characters shown) | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 25 | history | `packages/controller/test/minds-task-coordinator.test.ts` | `e9700e8` | `assignment_secret` | len 46; `TO…5'` | test fixture literal assigned to a `token`/`secret`-named field | **FIXTURE** |
| 26 | history | `apps/desktop/launcher-template.zsh` | `a3a1af8 … 4bf0dd4` | `assignment_secret` | len 30; (no characters shown) | launcher template: a quoted string matched by the `password=`/`token=` regex — a shell variable/label, not a credential | **FALSE_POSITIVE** |
| 27 | history | `apps/desktop/launcher-template.zsh` | `5d54723 … a3a1af8` | `assignment_secret` | len 30; (no characters shown) | launcher template: a quoted string matched by the `password=`/`token=` regex — a shell variable/label, not a credential | **FALSE_POSITIVE** |
| 28 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `250ba1a … a3a1af8` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 29 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `250ba1a … a3a1af8` | `jwt` | len 38; `ey…ff` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 30 | history | `apps/secret-broker/test/secret-broker-client.test.ts` | `250ba1a … a3a1af8` | `jwt` | len 92; `ey…8U` | synthetic JWT-shaped token in the Broker client test (used to prove the client never forwards bearer material) | **FIXTURE** |
| 31 | history | `packages/minds-adapter/test/http-client.test.ts` | `4ca836a … a3a1af8` | `openai_style_key` | len 33; `sk…YZ` | sk-live-…-shaped placeholder in the adapter HTTP-client test (asserts key material never leaves the Broker) | **FIXTURE** |
| 32 | history | `packages/minds-adapter/test/http-client.test.ts` | `5d54723 … 4ca836a` | `openai_style_key` | len 33; `sk…YZ` | sk-live-…-shaped placeholder in the adapter HTTP-client test (asserts key material never leaves the Broker) | **FIXTURE** |
| 33 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `5d54723 … 250ba1a` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 34 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `5d54723 … 250ba1a` | `openai_style_key` | len 36; `sk…AM` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 35 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `5d54723 … 250ba1a` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |
| 36 | history | `docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md` | `5d54723 … 250ba1a` | `openai_style_key` | len 33; `sk…YZ` | quotation of the same test placeholder inside the 2026-08-10 full-tree audit dossier | **FIXTURE** |

## Families

| family | rows | proposed verdict |
|---|---|---|
| `assignment_secret` | 4 | FALSE_POSITIVE |
| `assignment_secret` | 7 | FIXTURE |
| `jwt` | 9 | FIXTURE |
| `openai_style_key` | 16 | FIXTURE |

## C1.2 publication-branch consequence (pre-committed rule)

- No row is proposed `TRUE_SECRET`.
- **Verbatim secret-shaped fixture values exist in committed blobs** (the test files themselves, at HEAD and in history: `apps/secret-broker/test/secret-broker-client.test.ts`, `packages/minds-adapter/test/http-client.test.ts`, test fixtures matched by the assignment regex) → **default = clean-tree fallback** (canon §4), overridable only by an explicit owner ruling at `R-H3-VERDICTS` (e.g. `R-H3-VERDICTS: all FIXTURE/FALSE_POSITIVE; real-history publication authorized`).
- The committed `RAW_HITS.md` (852c4df) carries 6+4-character previews of fixture values — a hygiene finding recorded in `EVIDENCE_HYGIENE.md`; it does not add new verbatim values beyond the fixtures already in the tree.

## Owner ruling — `R-H3-VERDICTS` (received 2026-08-28 ≈07:00 HKT; recorded 07:03:49 HKT local — time source: executor machine `date`, NTP unverified per `docs/phase-h/time-source-capture.txt`)

Verbatim: «R-H3-VERDICTS: all 36 rows FIXTURE / FALSE_POSITIVE as proposed; TRUE_SECRET = 0. Real-history publication authorized, explicitly including RAW_HITS.md's historical 6+4-char previews and the eight stub-lane evidence JSONs (finding b). Sidecar eyeballed, one exemplar from each source-shape. I have personally deleted .local-raw-values.txt and verified its absence; record the owner-reported deletion.»

Effect (append-only; the table above is unchanged — its "proposed verdict" column is now the **owner's verdict** for every row):

| item | state after the ruling |
|---|---|
| rows 1–36 | 32 × FIXTURE, 4 × FALSE_POSITIVE, **0 × TRUE_SECRET** — owner adjudicated |
| `tree_secret_verdict` / `history_secret_verdict` | `TRUE_SECRET = 0` (owner adjudicated) → **`TREE = APPROVED_FOR_PUBLICATION`**, **`HISTORY = APPROVED_FOR_PUBLICATION`** |
| publication branch | **`REAL_HISTORY_PUBLICATION = AUTHORIZED`** (one public branch + one tag `rc7-elevation`); the C1.2 default clean-tree fallback is overridden by the explicit ruling, which names the `852c4df` `RAW_HITS.md` 6+4-character previews and the eight stub-lane evidence JSONs marked `CONTAINS-VERBATIM-SECRET-SHAPES` in `EVIDENCE_HYGIENE.md` |
| GitHub push-protection / secret-scanning prompts on the `sk-live`-shaped fixtures | expected; owner-clicked test-value / false-positive flow; never a history rewrite (R-H3 closure vocabulary) |
| owner sidecar `docs/phase-h/ws7/.local-raw-values.txt` | **owner-reported deletion** — deleted personally by the owner after eyeballing one exemplar per source-shape; executor verified absence **by name only** at 2026-08-28 07:03:49 HKT (original worktree — `ws7/` now holds only the three documents; clean Phase H worktree; exact-tag clone; `~/.Trash`; home-directory name search) — content never read, printed, summarized or copied by any executor |
