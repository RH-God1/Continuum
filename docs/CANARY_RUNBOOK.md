# Live Canary Runbook（RC1 · Moon 亲自执行；本文档不含任何可花钱的产物）

> status: STAGED_ONLY — 本文档由 RC1-W5 预置。编写与提交本文档的会话**没有**生成任何
> requestId、没有 prepare、没有 confirm、没有 W0 之外的任何 Broker 调用。
> authority: live canary 只能由 Moon 发起（工作单 §1 halt line；Moon queue 第 5 项）。
> precondition: C4 已达成（source == build == install == runtime == `rc1`），
> W0 余额充足（2026-08-25 记录：swarm 1204.33，历史单次会话消耗 ≈ 4–6 swarm）。

## 0. 预算与中止

- 预算：全程 ≤ 3 次付费动作；每动作已提交发送 ≤ 1（已测不变量）。
- 任一步出现 STOP 情形：停止尝试，保留现场，回到降级阶梯（见 §5）。
- COMPLETION_UNKNOWN 永远只用 GET 恢复；参照 2026-08-15 探针先例（STARTED→settled
  约 4 分钟、六轮对账），判定失败前给足宽裕窗口（≥ 15 分钟再考虑 check-once）。

## 1. 事前（零消耗）

1. 确认 `/api/status` 双身份均绑定 `rc1`（W4.4 已复验）。
2. 确认演示项目已按 Moon 批准的合成源文播种（`scripts/creator-demo-seed.ts`
   面向 live 实例的对应播种由 Moon 在界面上以「记一条 + 批准」完成，或按
   runbook 附录 A 的清单逐条录入——不要复用 dev 工作区数据）。
3. 采集哈希点 **before-A**（命令见 §4）。

## 2. Session A（LinkedIn 卡片）

1. 打开产品页「创作任务」：确认 LinkedIn 卡片 ready、X thread 卡片 waiting_on。
2. 点击「与 Mind 继续」→ 出站气闸：逐条核对记忆（主题/版本/哈希），按需勾选。
3. 「在确认时刻渲染精确出站清单」→ 核对清单与 payload SHA-256。
4. **确认授权**（这是第一次付费动作）。Runner 发送并结算；页面等待即可。
5. 结算后：LinkedIn 卡片 settled；**观察 X 卡片自动 ready（AFU beat，零人工输入）**，
   provenance 行记录结算 simulation。
6. 采集哈希点 **after-A**。
7. 在成果视图「拒绝并记录纠正」录入一条真实纠正并**人工批准**。

## 3. 重启与 Session B（X thread 卡片）

1. **完整停止** live 实例（桌面启动器 stop 或 SIGTERM PID）。
2. 重新启动；采集哈希点 **after-restart**。
3. 确认 X 卡片仍 ready、纠正仍在权威记忆中（重启不丢）。
4. 从 X 卡片进气闸：确认候选清单里**包含刚才的纠正**；确认授权
   （第二次付费动作）。
5. 结算后：成果视图读回 X thread 草稿 + 出站回执；核对草稿遵守纠正。
6. 采集哈希点 **after-B**。
7. Colophon 字幕页：两次贡献 + 纠正影响 + 从未出站清单齐备。

## 4. 四个哈希采集点（预置命令，只读）

在仓库根目录执行（live DB 与 Anchor 路径为规范 live 路径；只读 shasum）：

```bash
# before-A / after-A / after-restart / after-B 各执行一次，记录输出与时刻
shasum -a 256 "/Users/r/Documents/ChatGPT/香港黑马/data/live/continuum.sqlite"
shasum -a 256 "/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite"
date -u +"%Y-%m-%dT%H:%M:%SZ"
sqlite3 "file:/Users/r/Documents/ChatGPT/香港黑马/data/live/continuum.sqlite?mode=ro" \
  "SELECT COUNT(*) FROM minds_task_preparations; SELECT COUNT(*) FROM simulation_records;"
```

注意：after-restart 的哈希预期与 after-A **不同**是正常的（正常写入发生过）；
需要核对的是 `pnpm journal-anchor:verify` 通过与计数单调，不是字节冻结。
重启前后一致性由 W4.4 语义覆盖（该步在无写入窗口内比对）。

## 5. STOP 情形与降级

- 确认被 `AUTHORITY_HEAD_CHANGED` 拒绝：正常防护；重新打开气闸再准备（零消耗），不算失败。
- STARTED 后长期 unknown：GET-only 等待；超过宽裕窗口用界面「再查一次」（check-once）；
  永不重发 POST。
- 结算为 failed（回复未过严格验证）：预算允许时可重试一次新任务；否则降级。
- 降级阶梯（Moon 决定）：见 `docs/CLAUDE_CODE_WORK_ORDER.md` §9 与
  `docs/JAM_REQUIREMENTS_VERBATIM.md` 的合取裁定——降级方案必须仍能诚实覆盖
  三项要求，否则按不可参赛处理并由 Moon 决定叙事。

## 附录 A · Moon 批准的合成源文（W5 交付物；由 Moon 审定后定稿）

标题：《海风与霓虹：一个创作者的连续性实验》（合成样文，公开无风险）

> 这一周我把创作交给了一套会记账的系统：我说过的边界它记下来，我拒绝过的词它
> 不再用，我关掉页面再打开，任务还在原地等我。它不神奇——它只是把「记忆」当成
> 权威数据，把模型的每一次输出都当成待审的提案。每一次外发之前，它把要出门的
> 每一条记忆列成清单，版本、哈希、一条不多。我按下确认，才有一次真正的调用。

配套记忆清单（live 播种时逐条「记一条 + 批准」）：

| type | subject | claim（要点） |
|---|---|---|
| preference | voice.style | 冷静、精确、第一人称；短句优先；先事实后观点 |
| constraint | claims.no-exaggeration | 不用夸大宣传语；能力表述须可指向可验证记录 |
| mistake | rejected.phrase.revolutionary | 拒绝「革命性」及同类夸饰词 |
| project_state | project.facts | 长文约 4200 字；记忆是权威、模型只能提案、出站有精确清单、重启不丢 |
| commitment | open-task:linkedin_post | 改写为 LinkedIn 帖子（scopePath `/creator/hong-kong-notes/tasks/linkedin_post`） |
| commitment | open-task:x_thread:after=linkedin_post | 改写为 X thread（scopePath `/creator/hong-kong-notes/tasks/x_thread`） |

## 6. 2026-08-26 amendments（append-only · Moon landing order D-023 · executed by Claude Code）

1. **Precondition replaced:** "C4 == `rc1`" → the live PID's `/api/status` runtime **and** build identity name the
   demonstrated HEAD (tonight `dc5efc7`, PID 520), and a zero-write `probe.native_recall` prepare on that PID reads
   `safetyPolicy.maxAttemptedSendsPerWindow = 3` (H2). Moon re-checks the same value on screen (「查看完整授权呈现」)
   **before** confirm #1 and collapses it (it also shows mindId/workspaceId — D-022 #4/#5).
2. **Budget:** cap 3 = Session A + Session B + one retry; §0's "≤ 3 paid actions" unchanged. Balance figure in the
   header (B-009) is superseded by the read-lane reads before-A / after-B recorded in the private evidence packet.
3. **Abort (H3):** a credits-shaped refusal at confirm #1 → stop, report the exact error verbatim; `COMPLETION_UNKNOWN`
   consumes the retry — no automatic resend (Invariant 34; §5 unchanged), Claude Code flags Moon.
4. **Sequence tonight:** before-A balance read → Session A prepare → Moon confirms → observe to terminal → Session B →
   Moon confirms → terminal → after-B balance read. §2.7 (correction) and §3.1–3.3 (mid-run restart) are OPTIONAL
   cut items for Moon (`docs/CANARY_SHOT_LIST.md` §1 shot 7, §3).
5. **Hash points (§4) superseded by D-020:** Anchor unchanged · anchored-journal digests unchanged · per-table logical
   digest diff confined to declared non-authoritative tables (+ the expected authority movement: preparations +2
   (+1 retry), STARTED +2 (+1), per-send receipts/events) · replay-and-compare. Tools: `.agent-tmp/evidence-20260826/
   R-compare.sh` / `logical-digest.sh` (read-only, `immutable=1`).
6. **Live recording:** an observer polls `/minds-tasks?view=all` and `/creator-cards` every 2 s and appends every
   transition with UTC timestamps to `.agent-tmp/evidence-20260826/C-live-observation.jsonl`; RequestIds, actionIds,
   audit phases, terminal states and `interactionId`s come from there, not from memory.
7. **Seeding the live workspace** is a UI step by Moon (「记一条」→「批准」× 6, values = `scripts/creator-demo-seed.ts`
   SEEDS; the dev seed never targets live). Confirmed necessary tonight: `/creator-cards` = 0 before seeding.
8. **Stale launcher PID record after an ungraceful exit:** verify (PID absent, no listener, no handles on the live pair,
   `api.log` without `stopping`) → archive-rename `api.pid` → `api.pid.stale-<YYYYMMDD-HHMMSS>` → Moon relaunches via
   LaunchServices (D-024, LIMITATIONS #176). Never delete the record; never start the API from a tool (H1/D-019).

## 7. Phase 0 amendments（2026-08-27 · Moon FREEZE · executed by Claude Code）— identity, balance range, STOP ladder

1. **Identity precondition (replaces §1.1 and §6.1's wording):** the demonstrated build is tag **`rc3` = `dc5efc7`**
   (annotated 2026-08-27, receipt: `docs/STATUS.md` committed in `dc5efc7`, PASS 1146). A canary is valid only when the
   live PID's `/api/status` runtime **and** build identity both name the tag's commit and a zero-write prepare on that
   PID reads `safetyPolicy.maxAttemptedSendsPerWindow` equal to the launcher-carried cap (tonight 3). Later
   revisions move the tag forward only after `verify` PASS at that exact commit (P8; `rc4` = the Phase 0 docs commit).
2. **Balance range (metered, swarm; replaces §0's stale figure and B-009):** observed tonight 2026-08-26, two
   `creation.continue_work` sends: usage +8.2470 for both (≈ 4.12 per send); historical per-send 2.45–10.47
   (`docs/GROUND_TRUTH_STATEMENT.md` §11). Budget rule: hold ≥ cap × 10.5 swarm of headroom above the structural floor
   (`minimumCognitionBalance` 1) before confirm #1 — for cap 3 that is ≥ 32 swarm. `creditsStaged` movements are
   valuation, never spend; only the daily `usage` bucket and −Δ`creditsMinted` count as consumption.
3. **STOP ladder (supersedes §5 where they differ; each rung verified tonight):**
   - `CONFIRMATION_CHALLENGE_GONE` (confirm clicked after the 10-minute TTL) → zero cost by construction; verify
     read-only (task list, Broker audit effect lane, usage bucket) then re-open the airlock and render again.
   - `AUTHORITY_HEAD_CHANGED` → normal protection; re-render (zero cost).
   - `COMPLETION_UNKNOWN` after STARTED → the retry slot is consumed (H3); GET-only recovery runs by itself
     (2.5–4.5 min observed); do nothing for ≥ 15 min; then 「再查一次」 only; never a second POST.
   - `settled_failed` (reply failed strict validation) → one retry allowed only while STARTED count < cap; otherwise stop.
   - Credits-shaped refusal at confirm → stop, quote the exact error, Moon rules (no degradation is self-selected).
   - Stale launcher PID record after an ungraceful exit → §6.8 (archive-rename, never delete; Moon relaunches).
4. **Graceful stop for the record (Phase 0.1):** `kill -TERM <pid>` is the checklist path when the agent stops the API
   (the launcher payload is never executed by the agent, D-019); after exit, archive `api.pid` per §6.8 so the next
   LaunchServices start is not blocked. Cold A2 after the stop must equal the last live digests.
