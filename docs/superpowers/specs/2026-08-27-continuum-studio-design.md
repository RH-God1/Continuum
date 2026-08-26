# Continuum Studio design contract

> Status: implementation companion to the owner-approved work order  
> Authority: `CONTINUUM STUDIO — DESIGN + BUILD SPEC v1 — Moon, 2026-08-27 (~03:00)`  
> Scope: additive Studio UI plus the two explicitly authorized backend deltas

This document does not replace or reinterpret the owner's work order. It
records the implementation boundaries and traceability decisions needed to
build and verify it.

## Product question and information architecture

Studio has three primary routes, each answering one question:

- `#today`: What should continue?
- `#working`: What is the Mind doing?
- `#memory`: What does it remember, and why?

Proof, configuration, internal IDs, hashes, receipts, journals, and anchors
remain reachable through progressive disclosure. They do not compete with the
primary question on any screen.

## Authority and safety boundaries

- The paid path, cap, Broker effect calls, ledger schemas, alias construction,
  one-send/recovery semantics, and scene behavior are frozen.
- Studio talks only to existing read projections and the existing task
  preparation/confirmation paths.
- Development runtime is limited to the scratch, stub-only lane at
  `127.0.0.1:8899`. The installed API and `data/live` are not opened, started,
  stopped, or mutated.
- The Console remains the default entry. Its only authorized changes are one
  Studio entry link and persisted theme selection.
- Studio is additive and can be rolled back by removing that link and reverting
  Studio commits.
- Moon's pre-existing staged `BACKUP_MANIFEST.md` edit remains staged and is
  excluded from every Studio commit.

## Runtime architecture

The browser layer uses native ES modules, semantic HTML, CSS, and DOM APIs.
There is no framework, bundler, CDN, or runtime dependency.

Data flow is intentionally one-way:

```text
existing API projections
  -> api.js DTO mapping
  -> redact.js display boundary
  -> store.js
  -> route view render functions
  -> semantic DOM
```

Only `api.js` may depend on server DTO shapes. Components never own server
state. Server-provided strings enter the DOM through `textContent` or element
builders, never through `innerHTML`.

The backend may add only:

1. deterministic, server-computed preparation validator rows; and
2. the authorized creator-card settlement selection correction.

`GET /api/studio/bootstrap` is deferred unless measurement proves that existing
projection calls create an N+1 polling problem.

## Validation semantics

The airlock confirms a request to the Mind, not publication to a social
platform. Therefore server validators attest that the outbound request contains
the complete deterministic platform contract. They do not falsely claim to
have validated a draft that does not exist yet.

- LinkedIn contract: at most 1,300 characters; first two lines stand alone;
  two to four paragraphs; at most three hashtags; no engagement bait.
- X contract: four to eight posts; every post at most 280 characters; one idea
  per post; no clickbait.

Each validator returns `{id, ok, detail}`. Any failed row disables confirmation.
The UI only renders these rows; it does not recompute or override them.

## Settlement selection

Where a successful task's `resultRef` points to a simulation, that durable link
selects the settlement. Otherwise the latest successful simulation at the scope
is selected deterministically. A scope with one historical settlement remains
behavior-identical. No ledger or record schema changes are introduced.

## Visual and interaction invariants

- Exact owner-provided tokens live only in `styles/tokens.css`.
- `--thread` is an accent and real-lineage edge, never a state color.
- Monospace is reserved for evidence such as IDs, hashes, and receipts.
- Waiting pulse is the only sustained motion; reduced-motion disables it.
- One primary action per card; no nested cards or double borders.
- Plain Enter never confirms the airlock; click or Command-Enter does.
- Escape closes the topmost surface and focus returns to its invoker.
- Focus is trapped in modal sheets and drawers.
- All primary UI strings come from locale files with key parity.

## Display safety

`redact.js` is the single display choke point. Primary surfaces strip or replace
workspace/user/action/scratch identifiers, full opaque IDs, balance-like
amounts, and absolute `/Users/` paths. The proof drawer may show a truncated
value and provide a deliberate copy action without placing the full value in
visible DOM text.

## Completion evidence

Completion requires the owner-defined journeys, keyboard path, accessibility
checks, leak scan, theme/language/width screenshot matrix, hierarchy review,
fresh final-HEAD root gate, listener shutdown proof, receipt refresh, final tag,
and Git bundle. Any cut or unverified line is disclosed in `NOON_REVIEW.md`.

