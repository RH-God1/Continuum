# Continuum — four demo flows (Phase G2, 2026-08-27)

Every flow starts from the same reset state, needs no network, spends
nothing, and never touches the installed instance. Recording, editing and
narration are owner work; this file is the script the product supports.

## Reset (before every flow)

```bash
cd <clone under your home directory>      # not /tmp — see docs/LIMITATIONS.md #178
bin/demo-reset                             # stop the Sample lane, set its data aside, re-seed, restart
open http://127.0.0.1:8899/                # Studio · Today (EN default; 中 toggles zh-Hans)
```

First ever start in a clone: `corepack pnpm up` (builds once, then starts +
seeds; ~1 s once built). `bin/demo-reset` never deletes — the previous lane
is renamed to `data/dev/up.previous-<stamp>`.

Reset state (SAMPLE workspace, labelled in the header):

- LinkedIn post **settled**; X thread **ready**; newsletter **waiting** on X;
- boundary **#1** "End every draft with one verifiable fact." recorded
  *after* LinkedIn settled (a correction with a consequence);
- **one** pending proposal (X thread) — nothing auto-approves it;
- attention meter `2 of 3`.

---

## Flow 1 — A correction changes the next output, and the product says so

*Objects: Constraint → Outcome. Invariants: INV-4, D1–D5.*

1. **Today.** Point at the SAMPLE chip and the attention meter. Open the
   fold "Recent outcomes" → **LinkedIn post** → *View settled work*. The
   result shows the provenance row: the style rule and the two hard rules
   that governed it; **no "#1" chip** — boundary #1 did not exist yet.
2. **Memory.** Scroll to *Boundaries*: #1 `explicit correction · project`,
   soft, "End every draft with one verifiable fact."
3. **Today → X thread → Continue.** The airlock lists the server checks and
   the exact request; **Confirm** (or ⌘↩). Working narrates; it settles in
   a few seconds (stub engine).
4. **Working → View result.** The draft now ends with
   `Applied remembered guidance: End every draft with one verifiable fact.`
   and the provenance row carries the chip **shaped by #1**. Click the chip → Memory opens on that boundary.

What to say: *the memory changed, so the behaviour changed, and the product
can point at the boundary that did it.*

Executable twin: `apps/api/test/continuity-core-story.test.ts` › "CORE STORY".

---

## Flow 2 — Declining is teaching

*Objects: Proposal → Constraint → Abstention. Invariants: INV-2, INV-3, FB1–FB3.*

1. **Today.** The proposal card: *Why this / Why now / Relies on / cost:
   0 spend, 1 attention item*. Press **Not now**.
2. Type a reason ("Not this week — the thread should wait until the
   newsletter lands."), press **Decline**. Continuum offers a *candidate*
   boundary (soft, this lane, source `decline reason`). Edit or keep it,
   press **Remember**.
3. **Memory → Boundaries.** #2 appears with source *decline reason* and the
   lane chip. **Today** no longer shows the proposal; the next pass records
   an **Abstention** — open the fold "More, below the fold" to read
   `suppressing boundary #2`.
4. Optional: **Memory → #2 → Retract.** The next refresh proposes again.

What to say: *a decline never becomes a permission; it becomes a boundary
you can see, edit and retract.*

Executable twin: `continuity-core-story.test.ts` › "INV-1 … FB1–FB3".

---

## Flow 3 — Authorization is an object; revoke halts the lane

*Objects: Authorization → Proposal → held confirmation. Invariants: INV-1, INV-3, AU1–AU2, T1.*

1. Press the **lock** button (header). Grant: class **prepare**, scope
   **newsletter**, expiry 24 h, limit 3/day → **Grant**. The card shows
   *active*; note the sheet has no way to write a boundary.
2. **Today → X thread → Continue → Confirm.** When X settles, the pass
   proposes the newsletter; the validator finds the active authorization
   (and *only* that — no memory row can do this) and auto-approves; the
   follow-up preparer prepares it (3 s grace) and **holds** it.
3. **Today** shows **one** pending card: "1 confirmation waiting". *Review &
   confirm* re-opens the held airlock. Do **not** confirm yet.
4. Press **Escape**; open the lock button → **Revoke**. Refresh Today: the
   held card is gone; the lane is back to *ready*. Nothing left the machine.
5. (Alternative ending) Confirm instead of revoking: Working narrates the
   newsletter to settlement.

Executable twin: `continuity-core-story.test.ts` › "… AU2 with restart"
(revoke mid-flight) and `durable-challenges-restart.test.ts`.

---

## Flow 4 — A hard boundary refuses, and a restart loses nothing

*Objects: Constraint (hard) → Outcome (blocked). Invariants: INV-5, E2.3.*

1. **Memory → Remember a boundary.** Statement `Never quote the long-form
   title in the newsletter. forbid:"Sea Breeze and Neon"`, class **hard**, scope
   **newsletter** → *Remember*. (#3, hard, one lane.)
2. Run Flow 3 steps 1–3 (or, if the newsletter is already held, just
   *Review & confirm*) and **Confirm** the newsletter.
3. **Working → View result** on the newsletter: a **refusal sheet**, not a
   draft — "regenerated once, then refused", the violated boundary and the
   phrase it found. The X thread (other lane) is untouched: INV-4.
4. **Restart survival.** In the terminal running `pnpm up`, press Ctrl-C,
   then `corepack pnpm up` again. Everything — boundaries, proposals,
   authorizations, outcomes, any held confirmation — is exactly as before
   (`/api/health` shows `state: recovering` briefly, then `ok`).

What to say: *a refusal is a designed result; memory outlives the process.*

Executable twin: `continuity-core-story.test.ts` › "INV-5" and the SIGTERM
restart inside the third test.

---

## Troubleshooting

| symptom | cause | fix |
|---|---|---|
| `demo_reset_refused … not the dev instance` | port 8899 is held by something else | `CONTINUUM_UP_PORT=8901 bin/demo-reset` |
| Today shows *calm* with no cards | seeder skipped (lane not ready) | `node scripts/sample-seed.ts --base http://127.0.0.1:8899` |
| Banner "Continuum is recovering" | first poll after a restart | wait one refresh (≤10 s) |
| Held airlock says the confirmation is no longer live | it was discarded by Escape earlier | wait for the next follow-up pass or re-grant |
