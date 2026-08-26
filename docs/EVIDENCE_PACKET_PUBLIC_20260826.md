# Continuum — live canary evidence packet (PUBLIC layer, by construction) — 2026-08-26

> Generated 2026-08-26T16:45:09.814Z by `build-evidence-packet.mjs` from files recorded live; nothing here is typed from memory (H5).
> IDs are content-hash tags `⟦kind:sha256-12⟧` (same original → same tag); absolute balances are `⟦balance⟧`; deltas are kept.
> Demonstrated build: `dc5efc79537d9c1a127d25aac4428e63ca0ea602` · live PID 520 (started 2026-08-26T14:25:00.270Z via LaunchServices, Moon) · workspace ⟦workspaceId:sha256-1eb87edec66f⟧ · Mind ⟦mindId:sha256-e56fbfe9ed12⟧ · cap `maxAttemptedSendsPerWindow = 3` (read on this PID before any confirm).

## 1. Balances (Minds metered ledger, read lane; `keyExposed:false`)

- before-A: swarm ⟦balance⟧ · credits ⟦balance⟧ · staged ⟦balance⟧ · minted ⟦balance⟧ (requestId scr_67d2ff05-ee68-4fa8-a396-0707afb528e4, HTTP 200, keyExposed false); usage bucket 2026-08-26 4.285530854153257
- after-B: swarm ⟦balance⟧ · credits ⟦balance⟧ · staged ⟦balance⟧ · minted ⟦balance⟧ (requestId scr_5b5762f3-66c5-4e87-a1f4-ed1b7de07f4e, HTTP 200, keyExposed false); usage bucket 2026-08-26 12.532547555369774
- Δ swarm -14.69164270 · Δ credits 0.00000000 · Δ usage(08-26) 8.24701670

## 2. Continuum-initiated invocations tonight (causal ledger, from the live observer)

STARTED audits observed: **2** · creation tasks settled_succeeded: **2** (⟦actionId:sha256-d469ed185c96⟧, ⟦actionId:sha256-2cce3cb0f1cf⟧) · unknown/reconciling states observed: **19**.

| observed (UTC) | actionId | requestId | variant | actionState | audit phase | audit at | error | control | interaction | delivery |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-08-26T14:29:52.831Z | ⟦actionId:sha256-a198380e7e3e⟧ | ⟦requestId:sha256-f2cb11b1afc2⟧ | probe.native_recall | settled_succeeded | COMPLETED | 2026-08-15T07:50:58.920Z | — | — | ⟦interactionId:sha256-18d7b21b84a0⟧ | history_recovery |
| 2026-08-26T14:29:52.831Z | ⟦actionId:sha256-a404ab969601⟧ | ⟦requestId:sha256-90ba516cdaba⟧ | probe.native_recall | authorized | — | — | — | dispatch_expired | — | — |
| 2026-08-26T16:17:37.108Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | authorized | — | — | — | — | — | — |
| 2026-08-26T16:17:49.350Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | started | STARTED | 2026-08-26T16:17:48.419Z | — | — | ⟦interactionId:sha256-29f10cdb8457⟧ | none |
| 2026-08-26T16:17:59.560Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:05.713Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:11.865Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:18.020Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:22.121Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:36.480Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:18:40.585Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:19:09.505Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:19:13.620Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:20:11.169Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:17:58.930Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-29f10cdb8457⟧ | — |
| 2026-08-26T16:20:17.332Z | ⟦actionId:sha256-d469ed185c96⟧ | ⟦requestId:sha256-0235d48dd81e⟧ | creation.continue_work | settled_succeeded | COMPLETED | 2026-08-26T16:20:16.093Z | — | — | ⟦interactionId:sha256-29f10cdb8457⟧ | history_recovery |
| 2026-08-26T16:38:57.612Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | authorized | — | — | — | — | — | — |
| 2026-08-26T16:39:14.119Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | started | STARTED | 2026-08-26T16:39:12.165Z | — | — | ⟦interactionId:sha256-d39540c9511e⟧ | none |
| 2026-08-26T16:39:28.563Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:39:38.865Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:39:53.279Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:39:57.397Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:40:30.347Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:40:36.523Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:41:34.054Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:41:38.165Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | completion_unknown | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:43:37.293Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | reconciling | COMPLETION_UNKNOWN | 2026-08-26T16:39:26.509Z | REPLY_NOT_FOUND | — | ⟦interactionId:sha256-d39540c9511e⟧ | — |
| 2026-08-26T16:43:43.459Z | ⟦actionId:sha256-2cce3cb0f1cf⟧ | ⟦requestId:sha256-fda6e8b7fd04⟧ | creation.continue_work | settled_succeeded | COMPLETED | 2026-08-26T16:43:41.472Z | — | — | ⟦interactionId:sha256-d39540c9511e⟧ | history_recovery |

## 3. Creator cards (the autonomous follow-up beat, live)

| observed (UTC) | platform | status | scope | advancedBy (derived provenance) |
|---|---|---|---|---|
| 2026-08-26T15:34:25.509Z | linkedin_post | ready | `/creator/hong-kong-notes/tasks/linkedin_post` | — |
| 2026-08-26T15:34:33.729Z | x_thread | waiting_on | `/creator/hong-kong-notes/tasks/x_thread` | — |
| 2026-08-26T16:17:37.108Z | linkedin_post | running | `/creator/hong-kong-notes/tasks/linkedin_post` | — |
| 2026-08-26T16:20:17.332Z | linkedin_post | settled | `/creator/hong-kong-notes/tasks/linkedin_post` | — |
| 2026-08-26T16:20:17.332Z | x_thread | ready | `/creator/hong-kong-notes/tasks/x_thread` | by mind sim ⟦simulationId:sha256-096cfe67e522⟧ @ 2026-08-26T16:20:16.093Z |
| 2026-08-26T16:38:57.612Z | x_thread | running | `/creator/hong-kong-notes/tasks/x_thread` | by mind sim ⟦simulationId:sha256-096cfe67e522⟧ @ 2026-08-26T16:20:16.093Z |
| 2026-08-26T16:43:43.459Z | x_thread | settled | `/creator/hong-kong-notes/tasks/x_thread` | by mind sim ⟦simulationId:sha256-096cfe67e522⟧ @ 2026-08-26T16:20:16.093Z |

## 4. Restart + integrity (Phase R, D-020 gates)

- Stale PID record archived (`api.pid.stale-20260826-222209`, sha256 `c4928ac0…`), no delete, no agent start (D-024).
- PID 520 same at t+0/t+144/t+173 s; runtime and build identity both `dc5efc7`; `authorityIntegrity: verified`, anchor verified, 0 issues.
- Pre-canary: Anchor unchanged; 33/33 logical digests == F2; live DB bytes == F3 predicted rebuild hash `2a422655…`.

## 5. A2 — post-canary replay-and-compare

Anchor sha256 now `bc030a9724ba292d48901320b9387ae2ee24698176f183b21f370ec144b10d50` (F1 `1f74a06e7dc7eed31a4aab409748d5912a82584526bb7cde0eb01532b34c7f41`): **CHANGED — expected once authority journals advance with the anchored transactions; verify with `pnpm journal-anchor:verify` on copies**

Tables whose logical digest moved vs F2 (row counts before → after):

| table | F2 rows | now | Δ |
|---|---|---|---|
| `action_events` | 18 | 48 | +30 |
| `action_state` | 2 | 4 | +2 |
| `gate_receipts` | 9 | 41 | +32 |
| `impact_edges` | 3 | 24 | +21 |
| `memory_current` | 1 | 14 | +13 |
| `memory_events` | 5 | 70 | +65 |
| `memory_evidence` | 1 | 14 | +13 |
| `mind_audit_events` | 12 | 18 | +6 |
| `minds_task_notification_events` | 3 | 5 | +2 |
| `minds_task_preparations` | 2 | 4 | +2 |
| `outcome_observations` | 1 | 3 | +2 |
| `projection_heads` | 1 | 1 | +0 |
| `simulation_records` | 2 | 4 | +2 |
| `source_events` | 1 | 14 | +13 |

Expected movement (landing order A2): `minds_task_preparations` +2 (+1 if a retry happened), STARTED audits +2 (+1), per-send receipts/events; deviations are reported, not chased tonight.

**Anchored-journal verification (A2, executed 2026-08-26T16:46:13Z on scratch copies, never the live pair):** DB copy sha256 `80c2a242fa68fc38559391135c53c46426d5754064edad76ead67fee44c38302`, Anchor copy `bc030a9724ba292d48901320b9387ae2ee24698176f183b21f370ec144b10d50` → `node scripts/journal-anchor.ts verify` = **`verified` · `all_authority_journals` · `issues []`**; copies byte-unchanged after the run (`A2-journal-anchor-verify-on-copies.log`). The Anchor advancing from F1 is the expected consequence of the seed + two settled durable tasks (all anchored transactions), not a deviation.

**Reconciliation (R3 §3):** causal ledger tonight = 2 Continuum-initiated invocations (both `creation.continue_work`, one STARTED each, both settled via history recovery); metered usage bucket 2026-08-26 moved +8.24701670 between before-A and after-B, equal to −Δ`creditsMinted` to 7 dp; `credits` unchanged; the remaining swarm movement is `creditsStaged` valuation. Per-send ≈ 4.12 (metered, both sends) — recorded, not chased.

## 6. Governed continuity across Sessions A and B (read-only derivation, 2026-08-27)

The recorded task projections bind both `creation.continue_work` preparations and their completed audits to the same persistent alias, `⟦alias:sha256-dcc5d2120aea⟧`. Both tasks then settled through `history_recovery` on that alias. In Continuum's recorded transport contract, native conversation and history operations are addressed by alias; this is evidence that Session B continued in the same alias-addressed native Minds conversation as Session A.

This finding does **not** claim a separate Provider conversation ID: no such field is present in the recorded projections. Session A and Session B retain distinct action, request, preparation, and interaction identities, and each required its own confirmation and one-send execution.

Video caption: **Session B continues in Session A's native Minds conversation — persistent alias, fresh confirmation, one send.**

## 7. Unknowns (labeled)

- Whether Minds-side metering attributes tonight's usage exactly to the sends above is the account owner's check (R3 §3); this packet attests the causal side only.
- Anything not present in `C-live-observation.jsonl` (poll interval 2 s) is unknown (not observed).
