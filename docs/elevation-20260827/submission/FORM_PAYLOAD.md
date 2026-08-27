# DoraHacks BUIDL form payload — Creative Minds Jam #1 (Phase F S5, 2026-08-27)

> submission pointer: tag **`rc7-elevation`** (Phase H, annotated at the exact-tag-gated HEAD; resolve with `git rev-parse rc7-elevation^{commit}`) — supersedes `rc6-elevation` / `rc5.1-elevation` / `rc5-elevation`, which stay in history untouched
> form state: **READY_FOR_OWNER** — the DoraHacks BUIDL form sits behind a login wall (`https://dorahacks.io/login?redirect=/hackathon/creativeminds/buidl`: "Continue to DoraHacks with email, Google, or GitHub login"); no credential was entered, no field was filled, submit was never pressed. Evidence: `dorahacks-login-wall-2026-08-27.png`, `dorahacks-buidl-page-2026-08-27.txt` ("Submissions are set private by the hackathon organizer.").
> field set: `[ASSUMPTION]` the standard DoraHacks BUIDL form (name / tagline / description / track / tags / repository link / demo video link / website / team) — the live form was not opened; Moon maps each value onto the real fields and records any field missing here.
> tracked inside the tagged tree since `rc5.1-elevation`; the Phase G2 pointer update is part of the `rc6-elevation` tree (the earlier "untracked on purpose" note described the rc5 freeze only).

| field | final content |
|---|---|
| Project name | **Continuum** |
| Tagline | Persistent creator-continuity agent on Minds: the memory the Mind cannot own, the follow-up it opens by itself, and the one confirmation that can spend. |
| Track | **Content repurposing across platforms** (page track name verbatim) |
| Tags | persistent agent · memory · provenance · local-first · human-in-the-loop · content repurposing |
| Repository link (REQUIRED: GitHub/Gitlab/Bitbucket) | `⟦OWNER: public URL after S4 push⟧` — must resolve to tag `rc7-elevation`. No remote exists in the repository today (`git remote -v` empty, `F-STATE-PROBE.md`). |
| Demo video link (REQUIRED, 1.5–2 min) | `⟦OWNER: upload URL⟧` — local capture of the E2.3 restart survival is produced by S6 (`submission/video/`), bell OFF, `zeroSpend` visible; upload and the final 1.5–2 min cut are owner actions. |
| Website / live URL | none — local-first product (127.0.0.1 API + single-file web surface); not a captured requirement |
| Technical documentation | `README_SUBMISSION.md` (judge path) → `README.md`, `docs/ARCHITECTURE.md`, `docs/INVARIANTS.md`, `docs/MINDS_PROTOCOL.md`, `docs/LIMITATIONS.md`, `ELEVATION_REPORT.md`, `docs/elevation-20260827/` |
| Team / contact / logo | left blank — credentialed / owner-supplied |

## Description (paste-ready)

**Continuum — Persistent Creator Continuity Agent** · *Runs entirely on the creator's machine. A persistent Mind on Minds by Animoca Brands does the drafting; Continuum owns the memory, the manifest, and the proof.*

**The creator problem.** Working with a persistent Mind, a creator loses the thing that matters most between sessions: the boundaries — which voice, which claims are off-limits, which phrasing was already rejected, which platform task comes next. Chat memory is the model's memory: unauditable, unverifiable, and gone (or silently wrong) when it matters.

**The one job.** Take one long-form piece and repurpose it across platforms — a LinkedIn post, then an X thread — with the agent remembering your style, your hard rules, your rejections, and *what comes next*, across restarts, with proof.

**How the three requirements are met.**
- **Memory.** Style, constraints, rejected patterns, project facts and open platform tasks are human-approved records in an append-only local SQLite authority with a repository-external journal anchor. The Mind never owns them: each call binds exactly the records you check into its egress manifest — versions and SHA-256 per entry — and the result comes back with a receipt naming exactly those records.
- **Continuity.** Session B continues the same piece under the same boundaries; the manifest is rendered *at confirm time from current memory*, so a correction recorded after session A is part of session B's call. Stop and restart between the two: task state, boundaries, **pending confirmations** and follow-ups are derived from the log, never remembered by a process.
- **Autonomous follow-up.** When the LinkedIn task settles, the X-thread card flips to *ready* by derivation — zero human input, zero extra calls, provenance recorded, restart-proof. Under a one-time standing authorization, a delegated service principal *prepares* the follow-up itself at the derived due time — context assembled from current memory, exact manifest rendered, everything through the same policy gate — and stops at the human confirmation; a follow-up that a declared rule forbids is refused by the gate, visibly, with the rule named.

**Governance thesis — autonomy of initiative, never autonomy of spend.** Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves. One confirmed manifest permits at most one send, STARTED is durable before the effect, recovery is GET-only, and a structural cap bounds attempted sends per 24 hours.

**Live evidence.** On 2026-08-26 a real Mind executed the core path on the live instance: two owner-confirmed sends, both settled via GET-only history recovery, and the dependent X-thread card became ready by derivation with zero additional call (`docs/EVIDENCE_PACKET_PUBLIC_20260826.md`). The standing-authorization preparer and refusal are deterministic scene evidence (`corepack pnpm demo:scene2`); scene commands never spend.

**Studio (this tag).** A native-ESM creator surface — Today / Working / Memory, airlock with server-computed checks, Credits & lineage, a proof drawer that cannot be rewritten — rendered and audited for real: 64 screen×theme×locale×width captures, axe 0 serious/critical, keyboard-only confirmation, browser notifications opt-in and off by default (`docs/elevation-20260827/screens/index.html`).

**Verify it yourself (≈3 min).** `git clone --branch rc7-elevation <repo> && cd <repo> && corepack pnpm install && corepack pnpm verify` — structure, independence boundary, types, every suite, smoke → one PASS/FAIL line. Then `corepack pnpm demo:scene1` / `demo:scene2`.

**Honest limitations.** Local build, ad-hoc signed, not notarized; no production deployment; `independent_review: not_performed`; the Colophon Seal cryptography is experimental and not production-approved; the proposal-autonomy design is approved but unimplemented; four owner decisions are carried as *recommendation, unruled* (evidence location, scan scope, notifications on camera, challenge-journal location). The autonomous beat is deliberately narrow — derivation and preparation, never autonomous spend — that narrowness is the design claim, not a gap.

## Owner actions on the form (in order)
1. Log in at `https://dorahacks.io/login?redirect=/hackathon/creativeminds/buidl` (email code / Google / GitHub) — credential boundary.
2. "Submit BUIDL" → paste the fields above; repository link = the public URL from S4; video link = the upload URL from S6.
3. Press **Submit** — owner only. Save the confirmation page/receipt as `submission/receipt-<timestamp>.png` so the submission can be marked `CONFIRMED_COMPLETE`.
