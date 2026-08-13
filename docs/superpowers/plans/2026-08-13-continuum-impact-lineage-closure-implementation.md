# Continuum Impact Lineage Closure Implementation Plan

> **For Codex:** Execute with `superpowers:test-driven-development`; keep every fixture disposable, never open the
> live SQLite pair through a writable Store, and do not stage, commit, push, install, deploy, or call Minds.

**Goal:** Make simulations and promoted memory candidates participate honestly in correction propagation, with
exact provenance committed beside their existing records/events and Gate receipts.

**Design:** `../specs/2026-08-13-continuum-impact-lineage-closure-design.md`

## Task 1: Lock user-visible RED

**Files:**

- Modify: `packages/controller/test/continue-work.test.ts`
- Modify: `apps/api/test/api.test.ts`

1. Assert a simulation citation produces the exact `simulation -> memory / depends_on` edge.
2. Assert a fresh promotion produces `memory -> source -> simulation` and replay does not add edges.
3. Run only those tests and preserve the missing-edge failure.

## Task 2: Build deterministic edge constructors

**Files:**

- Modify: `packages/controller/src/proposal-gate.ts`
- Test: `packages/controller/test/continue-work.test.ts`

1. Add pure constructors for exact simulation citation and manual-candidate lineage sets.
2. Sort and deduplicate citations, fail above 64, and use the frozen ID namespaces.
3. Keep the caller-provided Record/result as input, never infer expected values from stored edges.

## Task 3: Enforce transactional persistence

**Files:**

- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/principal-tables.test.ts`
- Modify: relevant storage atomicity tests

1. Extend `commitSimulationRecord` and `commitDomainEventsWithGateReceipt` with exact `impactEdges` input.
2. Validate proposal, capability, Workspace, endpoint existence, relationship shape, and exact set before insertion.
3. Insert edges inside the existing outer transaction and refuse conflicting relationship identities.
4. Add invalid-shape, cross-Workspace, absent-target, cap, duplicate, and injected-failure rollback RED→GREEN.

## Task 4: Strengthen open-time authority verification

**Files:**

- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: storage reopen/tamper tests

1. Reconstruct simulation citation expectations from immutable records and their successful `simulation.continue`
   receipt.
2. Reconstruct manual promotion/note expectations from receipt capability/input plus the exact event batch.
3. Compare expected and actual relationship sets both ways; reject missing, extra, orphan, wrong-proposal, and
   wrong-capability edges.
4. Prove a clean close/reopen succeeds and tampered disposable pairs fail without touching live DB/Anchor.

## Task 5: Verify repair traversal and regressions

**Files:**

- Modify: controller Repair Engine integration test if the existing API flow does not exercise traversal

1. Correct the cited memory in a disposable Store and build a Repair Proposal.
2. Assert its explained path reaches simulation, source, and promoted memory; nothing is auto-applied.
3. Run controller, storage, API, authority-integrity, typecheck, and `git diff --check` gates.
4. Update registries/status only after implementation evidence is current.

## Task 6: Repair the exact released legacy omission explicitly

**Files:**

- Add: `packages/storage-sqlite/src/legacy-impact-lineage-repair.ts`
- Add: `packages/storage-sqlite/test/legacy-impact-lineage-repair.test.ts`
- Modify: `packages/storage-sqlite/src/index.ts`
- Modify: `packages/storage-sqlite/src/store.ts` only for read-time strict receipt recognition and historical-time
  citation verification

1. Build a read-only classifier/planner for a matched Schema-13 / Anchor-v4 pair. Derive the exact three
   relationships from immutable source receipt, four-event note transition, two simulation records, and their
   successful proposal/decision/receipt identities; never hard-code release object IDs.
2. Reject partial/conflicting relationships, cross-Workspace facts, identity/detail drift, mismatched Anchor,
   changed pair bytes, non-canonical files, and any confirmation not bound to the current operator, plan,
   presentation, pair hashes, and pre-repair checkpoint.
3. Append the strict reserved format-2 repair receipt, three historical edges, and Anchor-v4 checkpoint in one
   `ATTACH` / `BEGIN IMMEDIATE` transaction under rollback journaling and `synchronous=FULL`.
4. Inject failure after receipt, first edge, all edges, and Anchor insertion; require both file SHA-256 values to be
   unchanged after rollback. Prove a rerun writes zero bytes.
5. Prove close/reopen on v13/v4 and explicit v13/v4 to v14/v5 migration remain verified. Prove a memory that was
   active at simulation time but retracted later remains historically valid.
6. Run the classifier read-only against the verified NON_CONFORMING recovery-point clone. Do not invoke apply on
   that clone or the live pair; live execution requires a separate current owner confirmation.
