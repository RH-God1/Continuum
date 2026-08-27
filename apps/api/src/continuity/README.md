# `apps/api/src/continuity/` — behavioural continuity core (Phase G2)

The four objects behind "Outcome → memory change → changed behaviour →
explainable consequence": **Constraint** (a human-approved memory record
plus sidecar provenance), **Proposal**, **Authorization**, **Outcome**.
Memory remains the only authority; this directory adds a sidecar store and
pure logic — no authority schema change, no Runner change.

| file | responsibility | pure? |
|---|---|---|
| `resolver.ts` | Which boundaries govern a lane right now (scope containment, validity window, supersession, soft cap, suppression reasons); forbidden-phrase extraction and hard-constraint checks | yes |
| `engine.ts` | Outcome shaping; propose-or-abstain from a settled outcome; proposal validation (**takes no memory input — INV-1**); attention budget | yes |
| `store.ts` | `ContinuityStore`: append-only SQLite sidecar (`continuum-continuity.sqlite`, 0600) for constraint meta, resolutions, outcomes, proposal events, abstentions, authorization events | no (file) |
| `pass.ts` | The continuity pass run on card derivation / follow-up ticks: ensure outcomes, propose pending, settle executed, expire stale | no (ports) |
| `routes.ts` | `GET /continuity` snapshot; constraints capture/retract/supersede; proposal approve/decline (decline → candidate boundary); authorization grant/revoke (grant = standing `action.request`s + DelegationGrant on the W4 lane) | no (loopback) |

Wired from `apps/api/src/server.ts` (prepare hook → resolution; egress
`governing`; blocked outcomes filtered from cards; result route refuses).
Configuration: `CONTINUUM_CONTINUITY_STORE_PATH` (default next to the
authority DB; `off` disables). Tests: `apps/api/test/continuity-*.test.ts`
(resolver, engine, store, core story with SIGTERM restart). Invariants
INV-1…INV-5 are named in `docs/INVARIANTS.md` and asserted by those tests.
Modification caution: `routes.ts` and `pass.ts` must never grant from a
memory row or write a boundary from an authorization (INV-3).
