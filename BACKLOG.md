# BACKLOG — deferred items, one line each

> R2.1 §6 scope rubric: an item lands here when none of the three questions (acceptance property
> fails without it? axiom unprotected by a test? visible in video / README evidence?) is answered
> yes — one line here is the complete, correct handling. Owner-decided items are marked.

- **B-001** · Desktop install ceremony (old-order W4.3: ad-hoc sign → `codesign --verify --strict` → install to `~/Desktop` → installed == build == `rc1`; `spctl` rejection as stated limitation). **Optional per Moon ruling (a), 2026-08-26.** The build step itself stays in the verify sequence (DECISIONS D-003).
- **B-002** · Re-point the fallback tag `rc1` (currently `b17d92e`, never gate-verified — LIMITATIONS #171) to a re-verified revision. **Moon's call** after this commit's post-commit `verify` (D-006).
- **B-003** · Semantic retrieval for recall selection — pre-decided out of scope (R2.1 W2 guidance); recall stays deterministic (anchor / recency).
- **B-004** · Local OS notification on the autonomous card flip (old-order W3.4 optional polish; in-app card state suffices).
- **B-005** · Commit-procedure guard: regenerate `docs/project-map/file-registry.json` **after** staging, and never re-point `rc1` without a fresh `verify`. A pre-commit hook was considered; no acceptance property fails without it and it is judge-invisible → recorded here as procedure.
- **B-006** · Reconcile `docs/EVIDENCE_MANIFEST.md`'s field set to the R2.1 §5 FLOOR / TARGET evidence list (the old plan's §L6.1 field set is unrecoverable and superseded).
- **B-007** · Browser walkthrough of the four demo surfaces via `/chrome` (optional; `tests/web-accessibility.test.ts` 33/33 stands as automated evidence).
- **B-008** · Attribute the balance deltas observed between the two W0 reads (2026-08-25T05:05Z → 2026-08-25T18:12–18:20Z, i.e. 2026-08-26 02:1x Asia/Taipei; see docs/GROUND_TRUTH_STATEMENT.md §3): swarm −19.96, credits −101.00, with zero Continuum-initiated paid calls in both sessions. **Moon's platform accounting**; affects canary budget only. First reconciliation: `docs/GROUND_TRUTH_STATEMENT.md` §11 (R3 §11 item 5: `CHECKED` / `WAIVED`).
- **B-009** · `docs/CANARY_RUNBOOK.md` precondition figure (swarm 1204.33) is stale — refresh from a fresh read at canary time (owner-approved-changes-only file).
- **B-010** · `docs/HANDOFF_REPORT.md` Moon-queue items 1–4, 6–7 (publishability ruling, comprehension-check human, video tooling smoke, cognition-boost claim status, post-canary steps, official-response amendments) — **Moon-owned**, unchanged.
- **B-011** · launcher: a verified stale-PID-record recovery step (`CONTINUUM_LAUNCHER_ACTION=reclaim`: PID absent + no listener + no handles → archive-rename the record) so R0 does not need an operator to hand-verify process state (D-024, LIMITATIONS #176). Zero-spend; touches the launcher template → seal review packet refreeze.
