# DoraHacks BUIDL Submission — Staged Assets (2026-08-26)

> status: STAGED for Moon's final form check and posting (no publication, no push — H4). Supersedes
> `docs/BUIDL_SUBMISSION_DRAFT.md` (W6.4 draft) as the submission text; that draft is kept as history.
> Sources of truth: `docs/JAM-RULES.md` (rules; header signature pending), `docs/JAM_REQUIREMENTS_VERBATIM.md`
> (conjunctive ruling), `README.md`, `docs/LIMITATIONS.md` #168–#175, `docs/EVIDENCE_MANIFEST.md`.
> Canary facts filled 2026-08-26T16:5xZ from the public evidence packet (E4: nothing here is unexecuted).
> Fact labels: `[USER REQUIREMENT]` `[CONFIRMED FACT]` `[HISTORICAL DECISION]` `[ASSUMPTION]`.

## 0. The requirements sentence on repository visibility — quoted status

**Not present.** The captured verbatim requirements (`docs/JAM-RULES.md` §2, quote-block SHA-256
`2a97a89257d79088cc67f00bca3da1bfc5757e0f58bd3bf50b9b89a112e4a19a`) contain **no sentence about repository
visibility**; the seven lines are, byte-for-byte:

> Every submission must include a persistent Mind agent that solves a real creator problem. Your submission must demonstrate:
>
> * Memory — it remembers context across sessions
> * Narrative continuity — it continues from where it previously left off.
> * Autonomous follow-up actions — it can take action without requiring constant human reminders
>
> Both single-agent and multi-agent architectures are accepted.

The only related statement in the repository is the plan-level, **non-authoritative** summary in
`docs/JAM-RULES.md` §3: “submission format: DoraHacks BUIDL — working product, repository link, technical
documentation, demo video 1.5–2 minutes; a public live URL is not a verified hard requirement.” A “repository
link” implies judges can open it; whether the repository must be *public* is not captured anywhere. **[USER DECISION
REQUIRED]** Moon confirms on the live form (and signs `Submission-form checked at` in the JAM-RULES header) before the
visibility change, which H4 reserves to Moon.

## 1. Form fields

`[ASSUMPTION]` The field set below is the standard DoraHacks BUIDL form as commonly published; the live form was
never captured (`docs/JAM-RULES.md` §1: no submission-form check recorded). Moon maps each staged value onto the real
fields at posting time and records any field the form has that is missing here.

| field | staged value |
|---|---|
| Project name | **Continuum** |
| Tagline (one line) | Persistent creator-continuity agent on Minds: the memory the Mind cannot own, the follow-up it opens by itself, and the one confirmation that can spend. |
| Track | `[HISTORICAL DECISION — README/BUIDL draft]` **Track 2 · Content repurposing across platforms** — the track list itself is not in JAM-RULES; Moon verifies the track name on the form |
| Tags / categories | persistent agent · memory · provenance · local-first · human-in-the-loop · content repurposing |
| Repository link | `⟦Moon: URL after the visibility ruling⟧` — the staged export lives at the path in the session report; identity of the demonstrated build: `dc5efc7` |
| Demo video link | `⟦Moon: after recording/cut⟧` (1.5–2 min; the RECORDED live canary is the demo, `docs/CANARY_SHOT_LIST.md`) |
| Live URL / website | none — the product is local-first (127.0.0.1 API + single-file web surface); a public live URL is not a captured requirement |
| Technical documentation | `README.md` (60-second path + requirements mapping + architecture), `docs/ARCHITECTURE.md`, `docs/INVARIANTS.md`, `docs/LIMITATIONS.md`, `docs/EVIDENCE_MANIFEST.md` |
| Team / contact | `[Moon fills]` |
| Logo / cover | `[Moon supplies]` — no image asset exists in the repository |

## 2. Description (Markdown, ready to paste)

**Continuum — Persistent Creator Continuity Agent**
*Runs entirely on the creator's machine. Persistent Mind on Minds by Animoca Brands does the drafting; Continuum owns the memory, the manifest, and the proof.*

**The creator problem.** Working with a persistent Mind, a creator loses the thing that matters most between sessions:
the boundaries — which voice, which claims are off-limits, which phrasing was already rejected, which platform task
comes next. Chat memory is the model's memory: unauditable, unverifiable, and gone (or silently wrong) when it matters.

**The one job.** Take one long-form piece and repurpose it across platforms — a LinkedIn post, then an X thread — with
the agent remembering your style, your hard rules, your rejections, and *what comes next*, across restarts, with proof.

**How the three requirements are met** (the jam's three demonstrations are all mandatory — `docs/JAM_REQUIREMENTS_VERBATIM.md`):

- **Memory — remembers context across sessions.** Style, constraints, rejected patterns, project facts and open
  platform tasks are human-approved records in an append-only local SQLite authority with a repository-external
  journal anchor. The Mind never owns them: each call binds exactly the records you check into its egress manifest —
  versions and SHA-256 per entry — and the result comes back with a receipt naming exactly those records.
- **Narrative continuity — continues where it left off.** Session B continues the same piece under the same
  boundaries; the manifest is rendered *at confirm time from current memory*, so a correction recorded after
  session A is part of session B's call. The process can be stopped and restarted between the two: task state,
  boundaries and follow-ups are derived from the log, never remembered by a process.
- **Autonomous follow-up actions — acts without constant reminders.** Two beats. (1) When the LinkedIn task
  settles, the X-thread card flips to *ready* by derivation over authority — zero human input, zero extra calls,
  provenance recorded, restart-proof. (2) Under a one-time standing authorization, a delegated service principal
  *prepares* the follow-up itself at the derived due time — context assembled from current memory, exact manifest
  rendered, everything through the same policy gate — and stops at the human confirmation; a follow-up that a
  declared rule forbids is refused by the gate, visibly, with the rule named (`corepack pnpm demo:scene2`).

**Governance thesis — autonomy of initiative, never autonomy of spend.**
Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves.
One confirmed manifest permits at most one send, STARTED is durable before the effect, recovery is GET-only, and a
structural cap bounds attempted sends per 24 hours.

**Live evidence.** On 2026-08-26 a real Mind executed the core path on the live instance (build `dc5efc7`, PID 520): two owner-confirmed sends — the LinkedIn task (⟦actionId:sha256-d469ed185c96⟧: confirmed 16:17:36Z, one STARTED 16:17:48Z, settled via GET-only history recovery 16:20:16Z) and the X thread (⟦actionId:sha256-2cce3cb0f1cf⟧: STARTED 16:39:12Z, settled 16:43:41Z) — each with exactly one send, zero resends, and the X-thread card observed flipping to *ready* by derivation at 16:20:16Z with no human input. Identifiers, terminal states and timestamps are published as content-hash tags in `docs/EVIDENCE_PACKET_PUBLIC_20260826.md`; metered usage for the two sends reconciles to the causal ledger (+8.2470 in the day bucket = −Δ minted). Earlier live deliveries on other task variants (2026-08-11, 2026-08-15) are receipted in-repo.

**Verify it yourself (≈60 s to start).**
```bash
git clone <repo> && cd <repo>
corepack pnpm install
corepack pnpm verify          # structure, independence boundary, types, every suite, smoke → one PASS/FAIL
corepack pnpm demo:scene1     # continuity story incl. full stop → restart (deterministic engine, disclosed)
corepack pnpm demo:scene2     # autonomous prepare → human confirm → refused follow-up → restart (disclosed)
```
The retained canary packet proves the real-Mind draft path and the two owner-confirmed sends. The
standing-authorization preparation and refusal are deterministic scene evidence; scene commands never spend.

**Honest limitations.** Local build, ad-hoc signed, not notarized; no production deployment. The Colophon Seal
cryptography is experimental and explicitly not production-approved. Implementation and review were the same
actor (`independent_review: not_performed`). The autonomous beat is deliberately narrow — derivation and
preparation, never autonomous spend — that narrowness is the design claim, not a gap.

## 3. Track rationale (for the form's “why this track” field, if present)

Track 2 asks for content repurposing across platforms. Continuum's single user job *is* that job — one long-form
piece → LinkedIn post → X thread — but it competes on the part the track leaves implicit: the persistent Mind must
remember the creator's boundaries between the two platform tasks and between sessions, must open the next task by
itself, and must be auditable while doing so. The Mind is integral (it drafts every output); Continuum is the memory,
gate and proof layer that makes a persistent Mind usable for real creator work. `[AGENT INFERENCE]` No other captured
track statement exists in the repository; if the live form lists tracks differently, Moon decides.

## 4. Claim → evidence audit (R3 W5b: every posted claim maps to a runnable check or a retained receipt)

| claim in §2 | check / evidence |
|---|---|
| append-only local authority + external journal anchor | `corepack pnpm verify` (storage-sqlite suite, Journal Anchor v5 checks); live `/api/status` `journalTailAnchor: verified` |
| exact egress manifest, versions + SHA-256, receipt names exactly those records | scene 1 beats `airlock_prepare`/`egress_receipt`; live: the confirm sheet + 出站回执 on camera |
| manifest rendered at confirm time from current memory | scene 1 beat `correction_in_confirm_time_prepare`; `tests/…` confirm-time drift refusal (`AUTHORITY_HEAD_CHANGED`) |
| stop → restart keeps task/boundaries/follow-up | scene 1 (full stop → restart beats); Phase R restart of the live instance with tasks intact (evidence packet) |
| dependent card flips by derivation, restart-proof | scene 1 AFU beats; `packages/controller/src/creator-cards.ts`; live observation slot `afu_flip_live_observation` |
| standing authorization → clock-fired autonomous prepare → human confirm → refusal | scene 2 (22 beats); `packages/controller/test/followup-prepare.test.ts`; Invariant 80; `tests/preparation-lane-cannot-spend.test.ts` |
| at-most-once send, STARTED-before-POST, GET-only recovery, cap per window | `tests/minds-single-sender.test.ts`, `packages/controller/test/minds-task-expired-dispatch.test.ts`, `pnpm smoke:minds-task`; `safetyPolicy.maxAttemptedSendsPerWindow` in every confirm presentation |
| real Mind executed the core path (canary) | `docs/EVIDENCE_PACKET_PUBLIC_20260826.md` (2 sends, 2 settlements, live AFU flip, A2 replay-and-compare, anchor verified on copies; IDs as hashes, balances as deltas) |
| limitations as stated | `docs/LIMITATIONS.md` #168, #170, #174–#175 |
