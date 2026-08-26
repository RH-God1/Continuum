# DoraHacks BUIDL Page — Submission Copy (Draft, W6.4)

> status: SUPERSEDED 2026-08-26 — the submission text now lives in `docs/SUBMISSION_STAGING.md` (P1 staging under the landing order, D-023). This draft is kept as W6.4 history; do not post from it.

> status: DRAFT — lines marked ⚠PENDING may need amendment once the pending
> official response arrives (Moon queue item 7). Everything else is grounded
> in receipts that already exist. Final posting is Moon's action; nothing in
> this session published anything.

---

**Continuum — Persistent Creator Continuity Agent**
*Track 2 · Content repurposing across platforms · runs entirely on the creator's machine*

## The problem

A creator working with a persistent Mind loses the thing that matters most
between sessions: the boundaries. Which voice, which claims are off-limits,
which phrasing was already rejected, which platform task comes next. Chat
memory is the model's memory — unauditable, unverifiable, and gone (or worse,
silently wrong) when it matters.

## The one user job

Take one long-form piece and repurpose it across platforms — a LinkedIn post,
then an X thread — with the agent remembering your style, your hard rules,
your rejections, and *what comes next*, across restarts, with proof.

## The three requirements and how each is demonstrated

*(verbatim requirement text: `docs/JAM_REQUIREMENTS_VERBATIM.md`; the three
are conjunctive — all mandatory.)*

- **Memory.** Style, constraints, rejected patterns, project facts, and open
  platform tasks are human-approved records in an append-only local SQLite
  authority. The Mind never owns them; it receives exactly the records you
  check into each call's egress manifest — versions and SHA-256 per entry.
- **Narrative continuity.** Session B continues the same piece under the same
  boundaries — including a correction you recorded *after* session A: the
  confirm-time manifest always binds current memory versions. Proven across
  a full process stop and restart by a scripted end-to-end run.
- **Autonomous follow-up actions.** When the LinkedIn task settles, the
  X-thread card flips to ready on its own — a pure derivation over authority
  state: zero human input, zero extra calls, provenance recorded, and the flip
  survives restart because it is recomputed, not remembered.

**Governance stance:** autonomy of *initiative* (the agent derives what's next,
free and safe) is strictly separated from autonomy of *spend* (only an exact
human confirmation can release one paid send; at-most-once by construction,
STARTED-before-POST, GET-only crash recovery).

## Verify path (judges)

```bash
git clone <repo> && cd <repo>
corepack pnpm install
corepack pnpm verify
```

One command re-runs the entire gate — structure, independence boundary, types,
1,100+ tests, operational smoke — and prints a machine-readable PASS/FAIL with
identity consistency. The deep evidence (egress receipts, settlement audits,
journal-anchor verification) lives in the product's own surfaces.

## Honest limitations

- Local demo build: ad-hoc signed, **not notarized**, no production deployment.
- ⚠PENDING: live paid delivery on the *creation* variant — staged and fully
  rehearsed at zero spend; the live canary is owner-initiated. (Two earlier
  live paid deliveries on other variants are receipted in-repo.)
- Independent review not performed: same-actor implementation and review,
  and the experimental Colophon Seal cryptography is explicitly not
  production-approved.
- The autonomous beat is deliberately narrow: derivation and notification,
  never autonomous spend — that narrowness is the design claim, not a gap.

⚠PENDING: cognition-boost claim status and any wording the official response
requires.
