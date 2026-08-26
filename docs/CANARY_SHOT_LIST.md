# Recorded Live Canary — Shot List, Narration, and On-Screen Leak Flags

> status: STAGED 2026-08-26 (Claude Code, for Moon's recording of the FLOOR canary). The RECORDED canary
> **is** the demo (scene 1, live variant); the dev-instance recording in `docs/VIDEO_SCRIPT.md` stays the
> fallback (E4 labels visible). Sequence follows Moon's landing order C (Session A → Session B, no
> mid-run restart) with the two runbook steps that C omits marked OPTIONAL for Moon's cut ruling.
> Rules in force: H1–H5 (landing order), `docs/CANARY_RUNBOOK.md` §0/§5, D-022 #4–#6 (no mindId /
> workspace / balances on screen). Nothing here spends; the two confirms are Moon's clicks.

## 0. Pre-roll (off camera)

| step | who | what | evidence |
|---|---|---|---|
| P0 | Claude Code | R = GO (PID 520, identity `dc5efc7`, cap 3 read from a zero-write probe, D-020 gates clean) | `.agent-tmp/evidence-20260826/R-liveness-and-probe.log` |
| P1 | Moon (UI) | seed the six Appendix-A memories: 「记一条」→「批准」×6 (exact values in the session report) — inbox shows LinkedIn **ready** / X **waiting** | observer `C-live-observation.jsonl` (`CARD …`) |
| P2 | Claude Code | balance **before-A** via the read lane | `C-balance-before.json` |
| P3 | Moon | H2 read **off camera**: open the LinkedIn airlock → confirm sheet → 「查看完整授权呈现」→ `safetyPolicy.maxAttemptedSendsPerWindow` must read **3** → collapse the `<details>` (it also shows `bindings.mindId`/`workspaceId`) | already read on this PID by P0; the on-screen read is Moon's own check |
| P4 | Moon | window sizing per §2; terminal off screen; browser at `http://127.0.0.1:8787/`, page scrolled to 「创作任务」; 「AI 座席与授权」(`#sec-seat`) never in frame | — |

## 1. Shots and narration (target 1:30–2:00 after cuts; waiting time is edited out and captioned)

| # | on screen | narration (VO) | recorder notes |
|---|---|---|---|
| 1 | 「创作任务」inbox: LinkedIn card **ready**, X-thread card **waiting**（依赖 LinkedIn） | One long-form piece. Two platform tasks. The agent already knows the order. | cards render platform, title, status, scope — no IDs |
| 2 | 「与 Mind 继续」→ 出站气闸: per-memory checkboxes (voice.style, claims.no-exaggeration, rejected.phrase.revolutionary, project.facts …), each with version + record hash | Before anything leaves my machine, I see exactly what would leave: my style, my rules, the word I banned. Each entry, versioned and hashed. | scroll slowly; hashes are fine on screen |
| 3 | 「在确认时刻渲染精确出站清单」→ the confirm sheet: 平台合同 · 任务 acn_… · payload SHA-256 · 授权呈现 SHA-256 · 权威头 #n · 将出站的权威记忆（N 条） | One confirmation, one call. Not one more. The list is rendered now, from current memory — versions bound at this instant. | **LEAK #4:** grid cell 3 「Mind 座席」shows `<alias> · <mindId>`; keep `<details>` collapsed (**#4 + #5**); see §2 for the crop |
| 4 | press 「确认授权 · 与 Mind 继续」→ toast 「创作任务已授权，Runner 接管」; card shows running | — (cut) — | **confirm #1**. H3: a credits-shaped refusal here → stop and read the exact error to Claude Code; nothing else is clicked |
| 4′ | waiting (edited out; caption “Runner sends once · waiting edited out”) | — | observer records STARTED → settled with timestamps; `COMPLETION_UNKNOWN` → no resend, GET-only, Claude Code flags Moon |
| 5 | inbox again: LinkedIn **settled**; X-thread card now **ready** with the provenance line 「由 Mind 结算 `<simulationId…>` 于 …」 | I didn't touch anything. The moment the first task settled, the next one opened itself — no reminder, no scheduler; it is derived from the record of what happened. | **the live AFU beat** (EVIDENCE_MANIFEST slot `afu_flip_live_observation`) — hold 3 s |
| 6 | 「查看成果与出站回执」: the LinkedIn draft + 出站回执「这份成果由恰好 N 条记忆构成，此外没有任何内容出站」with subjects, versions, hash prefixes | And the draft comes back with a receipt: made from exactly these memories — nothing else. | receipt shows memory subjects/hashes, template version, interaction id — no #4–#6 fields |
| 7 · OPTIONAL (runbook §2.7) | 「拒绝并记录纠正」→ type one correction → approve it inline | I reject one habit in the draft — and my correction becomes a rule, through the same human approval as everything else. | zero spend, ~40 s; without it Session B’s “current authority” beat shows nothing new. **Moon decides** (cut note A3) |
| 8 | X card → 「与 Mind 继续」→ airlock → confirm sheet (the correction from shot 7 listed, if taken) | The next call includes the correction automatically — because the manifest is rendered at confirm time, from current memory. | same leak flags as shot 3; **confirm #2** (cap 3 = A + B + one retry) |
| 8′ | waiting (edited out) | — | — |
| 9 | X-thread result: 4–8 posts, first stands alone, obeys the rules (and the correction) + its egress receipt | The thread ends the way I told it to. Not because it remembers me — because my machine does. | brief side-by-side with the rule text if shot 7 was taken |
| 10 | Colophon 字幕页 (`#sec-credits`): 「Mind 贡献」×2 with settlement times · 「人的纠正」· 「从未出站」· 「自动接续」line | Every collaboration deserves credits: what the Mind did, what I corrected, and what never left my machine at all. | derived view; platform labels + times only |
| 11 | close on the inbox, both cards settled | Close the page. Restart the process. You lose neither the task, nor the boundaries, nor the follow-up. That's Continuum. | see §3 on the restart claim |
| P5 (off camera) | Claude Code: balance **after-B**; observer log closed; RequestIds + terminal states + timestamps into the evidence packet | — | `C-balance-after.json`, A1/A2 |

## 2. On-screen fields that leak D-022 #4–#6 (from the render code, `apps/web/index.html`)

| surface | field | leaks | handling |
|---|---|---|---|
| confirm sheet `#creator-confirmation` → `.manifest-grid` cell 3 「Mind 座席」(`renderCreatorConfirmation`, :3285) | `<alias> · <mindId>` | **#4 mindId** (the alias is `ctm-<sha256(workspaceId)[:20]>-<task>` — a hash, not the workspace ID) | size the window so the sheet's lower half (memory list + button) fills the frame, or blur/crop cell 3 in the cut; the `mindId` is a UUID in `<code>` |
| same sheet → 「查看完整授权呈现」`<details>` (:3295) | `bindings.workspaceId`, `bindings.mindId`, `safetyPolicy`, `runtimeAuthorization` | **#4 + #5** | never expand on camera; H2 read happens in P3 off camera |
| Trust-Lens confirm sheet `#trust-confirmation` (:2942) | same 「Mind 座席」cell | #4 | not part of the canary — do not open 「Personal Trust Lens」 |
| 「AI 座席与授权」`#sec-seat` (:4250–4251) | `Mind <mindId>` · `操作者 <operatorUserId>` · `<bindingId>` | **#4 + #5** | keep out of frame (bottom of the page); do not follow the nav link |
| inbox cards, airlock candidates, result + egress receipt, 字幕页, 「Minds 任务收件箱」 | action/interaction/simulation ids, memory subjects, versions, hashes, times | none of #4–#6 | fine on screen |
| balances (#6) | not rendered anywhere in the web surface; they exist only in Claude Code's read-lane terminal output | #6 only if the terminal is filmed | terminal off screen |
| browser URL bar | `http://127.0.0.1:8787/` (workspace id is only in XHR paths) | none | fine |

## 3. Persistence / restart — what the recorded canary does and does not show

- Landing order C has **no mid-run restart**. Cross-session persistence proofs available tonight: (a) Phase R itself — the
  live instance was restarted on RC bits at 14:25:00Z and the observer baseline at 14:29:52Z shows the prior durable tasks
  still present (`tasks=2`, the 08-14/08-15 probes) and every seeded memory survives the restart before Session A;
  (b) scene 1 (`corepack pnpm demo:scene1`, deterministic engine, disclosed) with its full stop → restart beat.
- OPTIONAL (runbook §3.1–3.3): an on-camera stop → LaunchServices relaunch between Session A and Session B (Moon performs
  both per H1/D-019; ~1 min; zero spend; Claude Code re-runs the D-020 gates afterwards). Adds the “restart — waiting edited
  out” beat from `VIDEO_SCRIPT.md` shot 8. **Moon decides** (cut note A3).
- Shot 11's line “Restart the process” is a claim about the product; if no on-camera restart is recorded, the claim is backed by
  (a)+(b) above and the video description must say so (E4).
