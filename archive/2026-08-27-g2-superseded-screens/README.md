# archive/2026-08-27-g2-superseded-screens/

Read-only retention of Phase F browser-QA captures that the Phase G2 harness
(`scripts/studio-browser-qa.ts`, journeys J1–J16) no longer produces, kept
per the archive-instead-of-delete rule. Not an input to any build, test, gate
or runtime; the contact sheet and `qa-ledger.json` in
`docs/elevation-20260827/screens/` never reference these files.

| file | origin | why superseded |
|---|---|---|
| `J7-airlock-x-thread.png` | commit `524a1a6` (Phase E1 evidence), sha256 `7d8e89f4cadc9e63…`, 200,148 bytes | J7 was "Refusal by declared boundary" (second airlock on the X thread + newsletter refusal); in G2 it is "Refusal by a hard boundary (INV-5)" and screenshots only `J7-refusal.png` |

Restore: `git mv archive/2026-08-27-g2-superseded-screens/J7-airlock-x-thread.png docs/elevation-20260827/screens/` (or read it from tag `rc5.1-elevation`).
