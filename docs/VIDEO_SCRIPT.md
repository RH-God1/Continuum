# Demo Video — Script and Shot List (W6.5)

> status: DRAFT for Moon's comprehension check (Moon queue item 6).
> **Adjusted 2026-08-26 (Moon ruling (b) · `DECISIONS.md` D-002/D-013 · R3 §7 W4):** Beat 2
> features the human confirm **as the product, not a workaround** — the agent's autonomous *prepare*
> (fired at the derived due time under a standing authorization) stops exactly at the confirmation,
> and a refused follow-up is shown with the rule that refused it. Rows 5a–5d are built and executed
> by `corepack pnpm demo:scene2`; if scene 2 is cut (FLOOR), rows 5a–5d go with it. Three
> beats, one arc, only the four polished surfaces on screen. No schema dumps,
> no hash walls, no Broker logs — deep evidence stays on the product's
> receipt surfaces for judges who go looking. Waiting time is edited out and
> said so. ⚠PENDING lines may change after the official response.

**Arc:** one long-form piece → LinkedIn post → (the agent opens the follow-up
by itself) → a human correction → restart → X thread that obeys the
correction → the credits page.

Total target: **1:30–2:00** (R3 §1: demo video 1.5–2 minutes). Per-scene second budgets (R3 §7 W5a):

| scene | budget | beats below | runnable as |
|---|---|---|---|
| 1 · continuity story | ~60 s | Beat 1 shots 1–4, Beat 2 shot 5 (the derived flip), 6–7, Beat 3 shots 8–10 | `corepack pnpm demo:scene1` |
| 2 · autonomy with confirm + refusal | ~30 s, **removable** | Beat 2 rows 5a–5d | `corepack pnpm demo:scene2` (dry run in scene-2 mode: standing authorization → derived due time → autonomous prepare from current authority → human confirm → refused newsletter → restart) |
| 3 · verification | ~20 s | Beat 3 shots 11–12 with the ancestry command on screen | `node scripts/demo-scenes.ts 3 --base http://127.0.0.1:8899 --workspace <scratch-workspace-id> --latest` (read-only; seeded dev lane required) |

---

## Beat 1 — Memory (0:00–0:50)

| # | Shot | Line (VO) |
|---|---|---|
| 1 | 创作任务 card inbox: LinkedIn card **ready**, X-thread card **waiting** | “One long-form piece. Two platform tasks. The agent already knows the order.” |
| 2 | Click **与 Mind 继续** → the airlock sheet; scroll the per-memory checkboxes (style, no-exaggeration rule, the rejected word, project facts), each with its hash | “Before anything leaves my machine, I see exactly what would leave: my style, my rules, the word I banned. Each entry, versioned and hashed.” |
| 3 | Confirm sheet: the exact manifest renders; press confirm | “One confirmation, one call. Not one more.” |
| 4 | Result view: the LinkedIn draft + the egress receipt (“produced from exactly N memories”) | “And the draft comes back with a receipt: made from exactly these memories — nothing else.” |

## Beat 2 — The follow-up opens itself, and stops at my confirmation (0:50–1:30)

| # | Shot | Line (VO) |
|---|---|---|
| 5 | Back on the inbox: the X-thread card is now **ready**, provenance line visible | “I didn't touch anything. The moment the first task settled, the next one opened itself. No reminder, no scheduler — it's derived from the record of what happened.” |
| 5a | Earlier, on the waiting X-thread card: press **授权一次：… 结算后由代理自动准备** — one ordinary confirmation (the standing authorization) | “I authorize the follow-up once, in advance: prepare it when it's due. Preparing costs nothing; sending will still be mine.” |
| 5b | The card shows **代理将在 HH:MM:SS 自动准备** (due = settlement + grace); the clock reaches it; the card flips to **代理已准备好出站清单** with the action id and “独立读回已验证” | “When it decided the follow-up was due, it prepared the next step itself — through the same gate, from my *current* memory — and stopped exactly here. Nothing has left my machine.” |
| 5c | Press **审阅代理准备的出站清单并确认**: the standard confirm sheet opens on the agent's manifest — it lists the correction I recorded *after* authorizing; press confirm — **the governance beat, shown as the product** | “Its manifest already includes the correction I made after I authorized it. This confirmation is the product, not a workaround: initiative is the agent's; spend is mine.” |
| 5d | The newsletter card: **代理的自主准备被门拒绝（裁决 FORBIDDEN）** with the declared constraint named — the refusal beat | “And a follow-up that breaks a rule I declared is refused — visibly, in the record, with the rule that refused it.” |
| 6 | Result view → **拒绝并记录纠正**; type the correction; approve it in the inline human gate | “I reject one habit in the draft — and my correction becomes a rule, through the same human approval as everything else.” |
| 7 | Quit the app / stop the process on camera (dock or terminal, brief) | “Now the part where most agents lose you —” |

## Beat 3 — Continuity closes (1:30–2:30)

| # | Shot | Line (VO) |
|---|---|---|
| 8 | Reopen. The inbox again: X-thread card **still ready**, correction visible in memories.（编辑说明：重启等待时间剪除，字幕注明 “restart — waiting edited out”） | “Restarted. The task is still ready. The correction is still law.” |
| 9 | Airlock for the X thread: the correction appears in the manifest, checked | “The next call includes the correction automatically — because the manifest is rendered at confirm time, from current memory.” |
| 10 | The X-thread result obeying the correction; brief side-by-side with the rule | “The thread ends the way I told it to. Not because it remembers me — because my machine does.” |
| 11 | The Colophon credits page, slow scroll: Mind contributions, the human correction, **what was never shared**, the autonomous continuation | “Every collaboration deserves credits: what the Mind did, what I corrected, and what never left my machine at all.” |
| 12 | Close on the inbox, both cards settled | “Close the page. Restart the process. You lose neither the task, nor the boundaries, nor the follow-up. That's Continuum.” |

---

**Production notes**
- Surfaces on screen: card inbox, airlock sheet, result + egress receipt,
  credits page. Nothing else.
- ⚠PENDING: if the canary settles live before recording, capture live runs;
  otherwise record on the dev instance (simulated transport) with the on-screen
  “simulated reply” labels honestly visible — never crop them out.
- The advanced/evidence detail (audits, anchors, receipts) is *mentioned* once
  verbally and never shown as a wall.
