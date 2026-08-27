# Elevation evidence — Phase E, 2026-08-27

> directory: `docs/elevation-20260827/`
> purpose: per-item evidence (tests + screenshots + receipts) for Moon's CONTINUUM ELEVATION — PHASE E order
> authority: none — evidence and reports only; runtime authority stays in `data/live` / the append-only SQLite authority
> generated_by: `scripts/studio-browser-qa.ts` (screens/), hand-written reports (*.md)

| path | what it is | regenerate |
|---|---|---|
| `E1-EXPERIENCE-SYSTEM.md` | E1.1 + E1.2 report: what shipped, tests, browser evidence, findings fixed, what is not claimed | hand-written |
| `E1.3-BACKEND-ERGONOMICS.md` | E1.3 report: task-projection paging, follow-up scan scope flag, `GET /api/health` | hand-written |
| `E2.3-DURABLE-CHALLENGES.md` | E2.3 report: append-only confirmation-challenge journal, restart proof (unit + 8899 stub lane) | hand-written |
| `PROPOSAL_AUTONOMY_DESIGN.md` | E1.4 design document for Moon's review — no code | hand-written |
| `MOON_DECISIONS.md` | Every decision queued for Moon during Phase E (E1.5 and later), none assumed; Phase F rulings R1–R5 appended verbatim | hand-written |
| `F-STATE-PROBE.md` | Phase F S0 read-only state probe: git/tag/remote outputs verbatim, canary ledger derivation, jam-page requirement extraction | hand-written from probe outputs |
| `submission/` | Jam-page evidence (headless-Chrome screenshot + rendered text; curl's 405 wall) and, later, `FORM_PAYLOAD.md` for the DoraHacks BUIDL form | captured / hand-written |
| `G2-DELTA-REPORT.md` | Phase G2 delta vs the 17:00 Phase F report (fixed schema: per item SHIPPED/PARTIAL/DEFERRED with evidence and test names; one row per INV-1…5; core-story and FB-chain rehearsal pointers; attention metric; HEAD/gate/tag/bundle/clean-clone/i18n rows) | hand-written |
| `screens/index.html` | Contact sheet: journeys J1–J16 (J12–J16 = Phase G2 flows) and the 64-cell screen × theme × locale × width matrix, re-run on the `pnpm up` Sample lane | `bin/demo-reset && node scripts/studio-browser-qa.ts --base http://127.0.0.1:8899 --out docs/elevation-20260827/screens --axe <local axe.min.js>` |
| `screens/qa-ledger.json` | Machine ledger for the same run (per-cell axe, leak scan, overflow, journey observations, run metadata) | same |
| `screens/*.png` | Real headless-Chrome captures named `<screen>--<theme>-<locale>-<width>.png` and `J<n>-….png` | same |

Rules for this directory:

- A screenshot is only ever a real browser capture of the stub-only dev lane (`127.0.0.1:8899`, `studioMode: demo`, `zeroSpend: true`); placeholders are prohibited and `tests/studio-elevation-evidence.test.ts` refuses a partial or invented run.
- Nothing here touches `data/live`, the installed API, the Broker, or a paid path.
- Reports separate `[CONFIRMED FACT]`, `[AGENT INFERENCE]` and `[USER DECISION REQUIRED]`; every unverified line is named.
