# JAM-RULES.md — Creative Minds Jam #1 official rules (repository-local authority under R3 §8 / E1)

> status: **PROVISIONAL_SEED — header values unsigned.** Seeded 2026-08-26 by Claude Code from
> `docs/JAM_REQUIREMENTS_VERBATIM.md` (Entry 1; quote-block SHA-256
> `2a97a89257d79088cc67f00bca3da1bfc5757e0f58bd3bf50b9b89a112e4a19a`) per Moon ruling (c).
> Per R3 §8 **Moon signs every header value**; until then the W5a scope freeze does not consume
> this file, and Claude Code neither interprets rules nor reconstructs them from the plan's summary
> (S5, §9). Corrections append with a new capture time — never edit the signed block in place.
> Authority flow: current official rules and submission form → captured by Moon → this file →
> consumed by Claude Code. This file is the repository-local authority, not a final authority over
> the live form: if Moon's final form check finds a change, Moon interprets it and updates this
> file first; only then does the final claim audit run.

## 1. Provenance header (R3 §8 — five required fields)

| field | value (Moon signs) | unsigned seed candidate, taken from the 2026-08-25 verbatim record — for Moon's convenience only, carries no authority |
|---|---|---|
| Captured at | `PENDING_MOON_SIGNATURE` | 2026-08-25 (quote copied verbatim by Moon during L0.1) |
| Official source | `PENDING_MOON_SIGNATURE` | https://dorahacks.io/hackathon/creativeminds/detail — section "Your submission must demonstrate:" |
| Submission-form checked at | `PENDING_MOON_SIGNATURE` | — (no submission-form check is recorded anywhere in the repository) |
| Checked by | `PENDING_MOON_SIGNATURE` | Moon |
| Known discrepancy | `PENDING_MOON_SIGNATURE` | — (none recorded; note: `docs/HANDOFF_REPORT.md` Moon-queue item 7 records a pending official response that may amend narrative claims) |

Signing procedure: replace each `PENDING_MOON_SIGNATURE` with the signed value, change the status
line to `SIGNED — <ISO-8601 capture time>`, and commit as Moon. Claude Code does not perform this step.

## 2. Rules text — byte-for-byte within the quote markers (from the verbatim record)

> Every submission must include a persistent Mind agent that solves a real creator problem. Your submission must demonstrate:
>
> * Memory — it remembers context across sessions
> * Narrative continuity — it continues from where it previously left off.
> * Autonomous follow-up actions — it can take action without requiring constant human reminders
>
> Both single-agent and multi-agent architectures are accepted.

The seven lines above, including the `>` markers and the final newline, hash to
`2a97a89257d79088cc67f00bca3da1bfc5757e0f58bd3bf50b9b89a112e4a19a` (verify:
`sed -n '/^> Every submission must include/,/^> Both single-agent/p' docs/JAM-RULES.md | shasum -a 256`).

## 3. Statements the plan (R2.1 §1 / R3 §1) makes about the jam that are NOT covered by the quote above

These are the plan's *summary*, not captured rules. Under E1 this file — once signed and extended
by Moon's capture — is the authority; until Moon captures the corresponding official text they
remain plan-level assumptions, flagged in every report:

- deadline **August 28, 2026, 23:59 HKT** (UTC+8);
- a persistent Mind agent is mandatory and must be integral to the product's core value; a
  stub-only submission does not satisfy the rules;
- judging axes: creativity, technical execution, user experience, quality of agentic-AI use;
- submission format: DoraHacks BUIDL — working product, repository link, technical documentation,
  demo video 1.5–2 minutes; a public live URL is not a verified hard requirement.

## 4. Owner ruling carried over (a decision, distinct from the rules text)

**[HISTORICAL DECISION — Moon, confirmed 2026-08-25]** (source: `docs/JAM_REQUIREMENTS_VERBATIM.md`
Entry 2) The three demonstration requirements are **conjunctive** — Memory, Narrative continuity,
and Autonomous follow-up actions are all mandatory; a submission satisfying only a subset is
treated as ineligible for Continuum's purposes.
