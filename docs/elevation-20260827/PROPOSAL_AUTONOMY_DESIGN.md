# Proposal autonomy v1 — design for Moon's review (E1.4, no code)

> phase: CONTINUUM ELEVATION — PHASE E (Moon, 2026-08-27) · item E1.4
> status: `DESIGN_NOW_BUILD_LATER` — **no proposal code exists**; E2.1 starts only after Moon approves this document (decision MD-2 in `MOON_DECISIONS.md`)
> claim it would license: "The Mind participates in deciding what happens next, inside recorded bounds."
> claim it must never license: the Mind spending, sending, or approving anything.

## 0. One-paragraph shape

A Mind (stub in v1; live later, under E2.2 authorizations) may emit a **proposal**: `{ next_action, reason, due_at, required_context }`. The controller validates it against the capability registry, the creator's authorization object, and the constraint graph; persists it append-only as a **proposal record** with the gate verdict; and, when `due_at` arrives and the verdict is `ALLOW`, executes it exactly the way the follow-up preparer executes today — as a `preparation`-domain effect (zero spend, zero authority writes, zero egress) whose only product is a live confirmation challenge for the human. Outbound confirmation is unchanged: nothing leaves without the exact human confirmation of the exact manifest. The Working timeline shows "Proposed by the Mind — reason: …". Every proposal, verdict, refusal and expiry is a decision record. Scene 4 proves the whole loop deterministically.

## 1. Where it sits in the existing architecture (nothing bypassed)

| existing mechanism | role in proposal autonomy |
|---|---|
| `packages/agency` constraint graph + authorization resolution (Invariant 22, 23) | proposals are compiled like any non-human intent: constraints only tighten; authorizations only widen "may propose", never "may spend" |
| `preparation` effect domain, `creation.followup.prepare`, service principal `svc_…102` (Invariant 80) | the **only** executable outcome of an accepted proposal in v1; the proposal changes *when* and *what* is prepared, never *whether* a send happens |
| `action.request` (human-only) | still the durable standing authorization; a proposal cannot mint an `action.request` — it can only select and schedule inside one the human already confirmed (E2.2 authorization object) |
| ProposalGate three-part binding (Invariant 7) | the proposal record's digest is the gate input; drift between record and execution voids execution |
| confirmation challenges (`MindsTaskApiService`) | the human confirm beat is the same challenge; expiry semantics unchanged (10 min); `POST /minds-tasks/discard` releases it |
| append-only authority (Invariant 3, 21) | proposals are declared once and superseded, never edited; refusals are receipts, not deletions |
| `docs/INVARIANTS.md` #80 | unchanged text; this design adds no new autonomy lane — it adds a **source of intent** inside the existing lane |

## 2. Proposal schema (contracts package, Zod, strict)

```ts
// packages/contracts/src/proposal-autonomy.ts  (proposed; not written)
MindProposalSchema = z.object({
  protocol: z.literal('continuum.mind-proposal.v1'),
  proposalId: z.string().regex(/^mpr_[0-9a-f-]{36}$/u),          // new prefix, redacted by Studio like the others
  workspaceId: WorkspaceIdSchema,
  principal: PrincipalBindingSchema,                               // kind: 'mind' | 'service'(stub) — never 'human'
  next_action: z.object({
    capabilityId: z.enum(['creation.followup.prepare']),           // v1: exactly one allowed capability
    scopePath: MemoryScopePathSchema,                              // the lane it wants to prepare
    taskVariant: z.literal('creation.continue_work'),
  }).strict(),
  reason: z.string().min(1).max(600),                              // free text from the Mind; display-redacted; never executed
  due_at: CanonicalTimestampSchema,                                // must be ≥ now and ≤ now + maxHorizon
  required_context: z.object({
    memoryIds: z.array(MemoryIdSchema).max(32),                    // must ⊆ egress candidates of scopePath at execution time
    parentScopes: z.array(MemoryScopePathSchema).max(8),
  }).strict(),
  basedOnAuthorityHead: WorkspaceAuthorityHeadSchema,             // what the Mind saw when it proposed
  emittedAt: CanonicalTimestampSchema,
}).strict();
```

Persisted record (append-only table `mind_proposals`, **new table, no existing schema modified**; schema v15 with explicit v14→v15 migration and v14-compatible read, mirroring the v13→v14 pattern):

```
mind_proposals(
  proposal_sequence INTEGER PK, workspace_id, proposal_id UNIQUE, record_json, record_sha256,
  verdict TEXT CHECK IN ('accepted','refused','expired','superseded','executed'),   -- appended as rows, never updated
  verdict_sequence INTEGER, verdict_receipt_id NULL, executed_action_id NULL, created_at
)
```
Rows are inserted once per state; the current state is the last row for a `proposal_id` (same pattern as `action_events`). The open-db check asserts: every `executed` row references an `action_events.started` for the same actionId; every `accepted` row has a gate receipt; no `refused` row has an executed successor.

## 3. Validation gates (in order; first failure refuses; all deterministic)

| gate | rule | refusal code |
|---|---|---|
| G1 schema | strict Zod parse; unknown keys refuse | `PROPOSAL_MALFORMED` |
| G2 principal | `principal.kind ∈ {mind, service}`; a human-kind principal is refused (humans use `action.request`) | `PROPOSAL_PRINCIPAL_NOT_ALLOWED` |
| G3 capability | `next_action.capabilityId` ∈ registry AND `effectDomain === 'preparation'` AND `requiredApprover === 'none'` (v1: only `creation.followup.prepare`) | `PROPOSAL_CAPABILITY_NOT_PROPOSABLE` |
| G4 authorization object (E2.2) | the project's authorization has `allowAutoPrepare: true`, is unexpired, not revoked, and `dailyCap` not exhausted for the day of `due_at` | `PROPOSAL_NOT_AUTHORIZED` |
| G5 standing intent | a human-confirmed `action.request` exists for the same capability whose scope **contains** `scopePath` (Invariant 23) | `PROPOSAL_NO_STANDING_REQUEST` |
| G6 constraints | constraint graph over `scopePath` yields no `forbid` for autonomous preparation (same check that refuses the newsletter lane in scene 2) | `PROPOSAL_FORBIDDEN_BY_CONSTRAINT` |
| G7 dependency | the lane's creator card is `ready` or will be `ready` by derivation at `due_at` (its dependency has settled) — a proposal may not skip a dependency | `PROPOSAL_DEPENDENCY_UNSETTLED` |
| G8 time bounds | `now ≤ due_at ≤ now + maxHorizonMs` (v1: 24 h); `due_at` earlier than the derived `dueAt = settledAt + graceMs` is clamped **up** to it (a proposal can delay, never accelerate past the grace) | `PROPOSAL_DUE_OUT_OF_BOUNDS` |
| G9 context | `required_context.memoryIds` ⊆ current egress candidates for `scopePath`; superseded/retracted ids refuse (the Mind may not resurrect a memory) | `PROPOSAL_CONTEXT_NOT_ELIGIBLE` |
| G10 authority drift | at execution time, the gate re-derives G4–G9 against **current** authority; any drift → `refused` with the drift reason; the proposal is not retried until a governance record changes (same rule as the follow-up preparer) | `PROPOSAL_STALE` |
| G11 rate | per-workspace open (accepted, unexecuted) proposals ≤ `maxOpenProposals` (v1: 3); per-day accepted proposals ≤ authorization `dailyCap` | `PROPOSAL_RATE_LIMITED` |

Only `ALLOW` at G1–G11 persists an `accepted` row and a gate receipt; every other outcome persists a `refused` row with the code — visible in Studio as "Continuum protected this boundary".

## 4. Execution at `due_at` (what "executes" means)

- The existing follow-up pass gains one more input: accepted proposals whose `due_at ≤ now`. For each, it re-runs G4–G10 and then calls the **same** `createFollowUpPrepareAdapter` path with `{ scopePath, selection: required_context }` under the service principal — i.e. a prepare (zero writes) that yields a live challenge for the human, exactly as scene 2 does today.
- The action's provenance carries `proposedBy: { proposalId, principal, reason }`; the Working timeline renders "Proposed by the Mind — reason: …" as the first step, before "Prepared".
- The human's confirmation is unchanged: exact manifest, exact hashes, click or Command-Enter. Expiry of the challenge marks the proposal `expired` (append) — no automatic re-prepare (bounded by G11 and the daily cap).
- **Stub-vs-live boundary (exact):** in v1 the proposal emitter is the deterministic stub Mind inside `scripts/dev-instance-main.ts` (an in-process function that returns a proposal object when a dependency settles). No live Mind emits proposals in v1: the Broker effect lane is not touched, no `message.send` occurs for proposing, no `conversation.create`. A live emitter is roadmap item 8 and requires: an E2.2 authorization object with `allowAutoPrepare`, a new Broker **read-lane** operation that returns the Mind's proposal from history (never an effect), and a separate Moon ruling. Everything above the emitter (schema, gates, persistence, execution, UI, Scene 4) is identical for stub and live, which is the point: the live switch changes the source of proposals, not their power.

## 5. Cost bounds (Moon fills the values; defaults shown are the agent's proposal)

| bound | default | enforced where |
|---|---|---|
| proposals accepted per workspace per day | `authorization.dailyCap` (proposed default 3) | G4/G11, counted from `mind_proposals` accepted rows per UTC day |
| open accepted-unexecuted proposals per workspace | 3 | G11 |
| horizon for `due_at` | 24 h | G8 |
| paid effect of a proposal | **0** — a proposal can only produce a preparation; the paid send stays behind the human confirm and the existing paid-attempt cap (`maxAttemptedSendsPerWindow`, untouched) | structural (G3) |
| Broker calls per proposal (stub v1) | 0 | structural |
| Broker calls per proposal (live, later) | 1 read-lane GET (history) per emission, 0 effect-lane | roadmap item 8 |

## 6. Refusal path

Refusals are first-class records, not errors: a `refused` row with a code, a gate receipt when the gate was reached, and a Studio surface — the card shows `Protected` and its decision record opens the reason (the existing refusal sheet). A refused proposal never blocks the human path: the human can still open the ordinary airlock on the same card. Refusals do not retry until a governance record changes (authorization grant/revoke, constraint change, memory correction) — at which point the next pass re-evaluates open proposals once.

## 7. Evidence shape

- Ancestry (`scripts/ancestry.ts`, scene 3) gains a line: `proposed by <principal> at <emittedAt> — reason "<redacted>" — verdict <accepted|refused:<code>> — executed as <actionId>`; the seven read-only GETs become eight (`/mind-proposals?actionId=`).
- Studio: Working first step "Proposed by the Mind — reason: …"; Result/Credits lineage gains a sixth node `Proposal` before `Source`; Proof drawer Raw tab shows the redacted proposal record.
- Scene 4 (`pnpm demo:scene4`): seed with a standing authorization + an E2.2 authorization object (`allowAutoPrepare: true, dailyCap: 2`) → LinkedIn settles → stub Mind emits a proposal for the X thread with `due_at = settled + 5 s` and a reason → gate accepts (receipt) → at due time the preparer executes it → human confirms the agent's manifest (the only step that could spend; stub transport, `zeroSpend: true`) → stub Mind emits a second proposal for the newsletter lane → refused by the declared constraint (G6) → a third proposal exceeding `dailyCap` → refused (G11) → full stop → restart → every proposal state is derived from the append-only rows (no in-memory schedule) → machine-readable receipt `creator_dry_run_passed, scene: 4`. Deterministic engine, disclosed.

## 8. What this does not change (frozen)

Alias construction · one-send / GET-only recovery · existing ledger schemas (new table only) · paid-attempt cap default · `action.request` human-only · Invariant 80 text · Console.

## 9. Open questions for Moon (answer before E2.1)

1. `dailyCap` default (3?) and `maxOpenProposals` (3?) — §5.
2. Should a proposal be allowed to **delay** beyond the derived due time (G8 clamps only upward)? Recommendation: yes, up to the 24 h horizon.
3. Should `reason` be shown to judges verbatim (display-redacted) or summarized? Recommendation: verbatim, redacted.
4. Should refusals notify (E1.2 `refused` kind) — recommendation: yes, they already do through the card transition.
