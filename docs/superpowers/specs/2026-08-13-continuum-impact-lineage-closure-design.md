# Continuum Simulation / Promotion Impact Lineage Closure

> status: OWNER_DIRECTED_REQUIRED_REPAIR
> task_id: `CONTINUUM-TRUE-LANDING-20260813`
> implementation_status: DISPOSABLE_REPAIR_AND_OPEN_VERIFICATION_IMPLEMENTED
> independent_review: not_performed

## 1. Why this is required

Continuum already stores simulations and locally promoted memory candidates, and the Repair Engine already traverses
`depends_on` / `derived_from` edges in reverse dependency order. The current dispatch paths do not connect those
records to the Impact Graph. A correction to a memory can therefore appear contained even when a simulation cited
it and the owner promoted a concept derived from that simulation.

This is a correctness defect in an existing promised path, not a new autonomous behaviour. The repair adds
authority-visible provenance only; it does not auto-correct, auto-promote, auto-approve, or perform an external
effect.

## 2. Frozen causal direction

The graph direction follows the existing traversal contract: the dependent is `from`, and the evidence or basis is
`to` for `depends_on` and `derived_from`.

```text
promoted memory --derived_from--> manual source
manual source   --derived_from--> simulation
simulation      --depends_on----> every cited memory
```

Starting a repair at a corrected memory therefore reaches the simulation, its promoted source, and the promoted
memory in order. Every edge carries the proposal id and timestamp of the Gate transition that created it.

## 3. Exact edge sets

### 3.1 Simulation commit

For a `continuum.simulation-record.v1`, take the distinct union of every concept's `respectsMemoryIds` and
`challengesMemoryIds`, sorted by UTF-8 bytes. The committed edge set must be exactly one
`simulation -> memory / depends_on` edge per referenced id.

- Every memory must exist, be in the same Workspace, and be active at dispatch time.
- Empty citation sets are allowed only if the simulation schema/provider contract allows them; the commit must not
  invent an edge.
- The exact set is capped at 64. A larger set fails before any record, audit, receipt, or edge is committed. Silent
  truncation is forbidden because it would make a later repair falsely complete.

### 3.2 Promotion commit

A fresh `simulation.promote` transition commits exactly two edges beside its four domain events and Gate receipt:

1. `{memory: result.memoryId} -> {source: result.sourceEventId}` with `derived_from`;
2. `{source: result.sourceEventId} -> {simulation: input.simulationId}` with `derived_from`.

The source, candidate memory, and simulation must all resolve in the same Workspace. A manually captured note is
not a simulation promotion and gets only `memory -> source / derived_from`.

An idempotent replay has no domain events and writes no edges. It may append the ordinary Gate receipt that records
the replay attempt, but that receipt has an empty event batch and cannot authorise replacement lineage. The replay
must verify that the already-stored edge set is present and exact; if historical data has the objects without the
required lineage, the operation fails as `integrity recovery required` instead of silently claiming a successful
replay.

## 4. Deterministic identity

Edge ids use the existing `continuum.impact-edge.v1` namespace and include the authorizing proposal plus the full
relationship identity:

```text
simulation citation: [proposalId, "simulation-memory", simulationId, memoryId]
promotion source:    [proposalId, "promotion-source-simulation", sourceEventId, simulationId]
candidate evidence: [proposalId, "manual-memory-source", memoryId, sourceEventId]
```

The relationship uniqueness key already enforced by SQLite remains the semantic deduplication boundary. An ID
collision or same relationship under a different proposal must fail verification rather than being swallowed by
`ON CONFLICT DO NOTHING`.

## 5. Atomicity and open-time verification

- Simulation record, optional COMPLETED Minds audit, exact citation edges, rate-limit consumption, and Gate receipt
  commit in one SQLite transaction.
- Fresh promotion/note domain events, exact lineage edges, and Gate receipt commit in one transaction.
- Runtime commit validates proposal, Workspace, capability, endpoint existence, and exact edge set before insertion.
- The open-time authority verifier reconstructs the expected lineage from stored simulations plus successful Gate
  receipt inputs/event ids and compares it to stored edges in both directions. An orphan, extra, missing,
  cross-Workspace, wrong-capability, or wrong-proposal edge makes the store non-operable.
- Failure injection must prove zero partial record/event/edge/receipt persistence.

The live Schema remains unchanged: `impact_edges` already exists. Existing live records need a separate, explicit,
reversible repair transition if verification finds missing historical edges; opening a live database must never
auto-backfill authority data.

## 6. RED acceptance

1. A local simulation citing an active memory persists the exact citation edge.
2. A fresh promotion persists both promotion edges and the whole chain is traversable from the cited memory.
3. Replaying a complete promotion adds no domain events or edges; its ordinary replay receipt remains allowed.
4. A replay with missing lineage fails honestly.
5. Cross-Workspace, absent target, wrong proposal/capability, duplicate relationship with different identity, and
   more than 64 citation memories fail before commit.
6. Injected edge insertion failure rolls back the simulation/promotion record, domain events, audit, receipt, and
   rate-limit consumption.
7. Close/reopen accepts the correct graph and rejects a tampered, missing, or extra edge when the journal/anchor
   evidence is correspondingly invalid.

## 7. Non-goals

The correction-propagation path does not decide whether an affected item is still valid, does not auto-apply a
content repair, does not mutate a live DB during verification, and does not treat a local simulation as external
evidence. Repair proposals remain human-reviewed Gate inputs. The separate transition in section 8 repairs only
the exact historical provenance omission after an explicit owner confirmation.

## 8. Released-v13 explicit repair transition

The released Schema-13 / Anchor-v4 pair predates the exact-lineage write contract. Its three omitted relationships
are therefore a **retroactive authority omission**, not permission for an opener to invent history. Ordinary
`ContinuumSQLiteStore.open()` remains non-mutating with respect to this defect: it fails closed on missing managed
lineage and never invokes the repair API.

The only write path is the dedicated offline API exported by `@continuum/storage-sqlite`:

1. `inspectLegacyImpactLineageRepair({ databasePath, journalAnchorPath, now })` opens both files read-only, verifies
   the exact released v13/v4 profiles and current Anchor checkpoint, and returns either
   `LEGACY_IMPACT_LINEAGE_UPGRADE_REQUIRED` or `LEGACY_IMPACT_LINEAGE_REPAIR_ALREADY_APPLIED`.
2. The returned plan binds the database instance, Workspace/operator, source receipt/proposal/record identities,
   original pair SHA-256 values, pre-repair Anchor checkpoint sequence/digest, all three complete edge records,
   expiry, plan digest, and owner presentation digest.
3. `applyLegacyImpactLineageRepair(...)` accepts only that exact unexpired plan plus a confirmation from the active
   `workspace_operator_bindings.operator_user_id`. A caller cannot substitute a generic “human” identity, another
   presentation, another pair hash, or another checkpoint. Later operator rotation does not invalidate the receipt:
   open-time verification resolves the operator binding that was active at `confirmedAt`, not the current binding.
4. The API re-verifies the complete plan after `ATTACH` and `BEGIN IMMEDIATE`, with both files already in `DELETE`
   journal mode and `synchronous=FULL`. One transaction appends a format-2
   `authority.legacy-impact-lineage.repair` Gate receipt, the three original causal edges, and an Anchor-v4
   checkpoint. The receipt completion time is the actual repair time; each edge retains its historical causal time.
5. A complete rerun is a byte-zero-write `already_applied` result. Missing, partial, conflicting, cross-Workspace,
   wrong-ID, wrong-detail, wrong-proposal, or receipt-without-edge states fail closed.

The reserved capability is deliberately absent from the ordinary capability registry and ProposalGate/API
dispatch surfaces. Its execution input uses the strict
`continuum.legacy-impact-lineage-repair.v1` schema; it contains structured relationships and source identities,
never an unstructured stdout assertion. A real pair may be mutated only after a separate current owner
authorization supplies that run's confirmation. Disposable tests may use a fixture confirmation.

Simulation eligibility for this repair and for open-time verification is evaluated at the simulation record's
historical Gate cursor and receipt time by replaying the fully verified immutable memory-event chain. A later
legitimate retract/supersede does not make the earlier active citation false. Open-time verification also recognizes
the reserved receipt only through its strict schema and checks that the Anchor still contains the exact pre-repair
checkpoint named by that receipt.
