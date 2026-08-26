# Continuum Studio 午间审查回执

> task: `CONTINUUM-STUDIO-DESIGN-BUILD-V1`
> spec: `Moon, 2026-08-27 (~03:00)`
> receipt_time: `2026-08-27T05:13:48+08:00`
> baseline_tag: `pre-studio`
> candidate_head_at_receipt_draft: `d9a750d`
> product_default_entry: `Console` (`/`)
> studio_entry: `/studio/#today`
> completion_status: `VALIDATION_INCOMPLETE`

## 1. 一句话结论

Studio 的 J1 真实性修正、J2 原生 ESM 地基、J3 MUST 界面、J4 SHOULD 界面、J5 连续性证据和 J6 视频包已按小提交进入候选 HEAD；本地构建、类型、合同、场景、边界与 **1202/1202** 项测试全部通过。

但授权的 Chrome 路径对 `127.0.0.1:8899` 返回 `ERR_BLOCKED_BY_CLIENT`，内置 Browser 路径不可用，所以未伪造 Playwright/截图/axe 证据。K4 的 axe 与真键盘验收、K5 截图 DOM 泄漏扫描、K6 真实渲染矩阵、K7 视觉层级审查仍未验证。因此本次不宣称 `LANDED`、不宣称发布就绪，且在这些门禁成绿前不创建 `rc5-studio` 发布候选标签。

## 2. 安全边界回执

| rail | observed result | evidence boundary |
|---|---|---|
| A1 paid path frozen | PASS | 未运行 Minds 命令，未调用 Broker effect，未修改 cap 默认值；Broker 构建自检报告 `keyValuesRead: 0`, `networkCalls: 0` |
| A2 live/installed API | PASS WITH INCIDENT DISCLOSED | 从未打开 `data/live`；从未启停安装 API；只运行 `127.0.0.1:8899` + `.agent-tmp/studio-20260827/` scratch 对；最终 8899 与 8787 都无监听 |
| A3 frozen surfaces | PASS IN DIFF/TEST SCOPE | alias 构造表达式仍在 `minds-task-preparation.ts:369`；`schema.ts`、`minds-task-runner.ts`、`scripts/live-minds.ts` 相对 `pre-studio` 无 diff；Console 只增加一个 Studio 入口与主题持久化 |
| A4 Git/manifest | PASS | 开工前建立 annotated tag `pre-studio`；Moon 原有的 staged `BACKUP_MANIFEST.md` 修改未纳入任何 Studio 提交，仍保持 staged |
| A5 ambiguity/risk | PASS | 视觉自动化不可用时停止相应声明；未用占位截图或静态合同冒充 axe/Playwright 证据 |

### 2.1 开发通道环境继承事件

第一次启动 scratch API 时，进程继承了宿主环境中的 `CONTINUUM_MIND_ID` 与非零 cap，因此预检一度诚实显示 LIVE。发现后立即停止该 scratch 进程，当时只做了 GET 检查，没有 POST/确认/发送。随后用 `env -i` 和显式 scratch 参数重启，状态为 DEMO、cap 0、preflight 5/5，且没有 Mind/Broker 变量。

停机后的 scratch 只读检查：

- `mind_audit_events`: 2 个 STARTED + 2 个 COMPLETED，两个交互全部已配对结算，unsettled = 0；
- `minds_task_control_events`: 0；
- 8899: `NO_LISTENER`；
- 8787: `NO_LISTENER`。

这些是 scratch 与命令路径证据，不扩大成对外部网络的独立流量证明。

## 3. 已实现的产品线

### J1 — Truth pass

- README 改为 2026-08-26 已记录 canary 事实：两次 owner-confirmed send 都经 GET-only history recovery 结算；不再声称 stale pending。
- README 与提交候选文本都使用决定句：“Continuum derives when the next task becomes eligible and prepares it autonomously; the Mind drafts; you confirm anything that leaves.”
- `SUBMISSION_STAGING.md` 只填写不需 Moon 决定的事实字段；JAM-RULES 与 Moon 专属五个签名位未被代签。

### J2 — Foundation

- 无框架、无 bundler、无 CDN、零 runtime dependencies 的 Native ES modules。
- 全部决定 token 位于 `apps/web/studio/styles/tokens.css`；系统 zh 字体栈、亮/暗颜色、间距、圆角、动效与证据 mono 边界已钉定。
- `en.json` / `zh-Hans.json`: 197 对齐 keys；语言默认与手动持久化完成。
- 单一 store；`api.js` 是唯一 server shape 接触点；`redact.js` 是主表面降敏单一窄口；`state-display.js` 是后端状态叙事的唯一映射。
- 每个 Studio 源文件 <=300 行；不使用 `innerHTML` 插入 server 字符串。

### J3 — MUST screens

1. **Working / timeline**: Prepared → Confirmed → Sent once → Waiting → Recovering read-only → Settled，同时显示绝对时间与 500ms 内更新的 elapsed 叙事；只在真谱系边上绘制 thread。
2. **Airlock / checks**: 服务端纯 validator 生成逐行 ✓/✗；任一失败禁用确认；只有 click 或 Command-Enter 可确认，plain Enter 永不确认；后端重算而不信任客户端。
3. **Preflight / mode strip**: Demo/Live 持久真相条；五个状态行；Demo 零设置；Live Broker health 没有证据时失败关闭，不为了变绿发起探测。
4. **Today**: 最多 5 张连续性卡；每卡一个 primary action；why-next 来自真实前置结算关系；空态含问题说明、一个主操作与 Help 链接。

后端 H2 最小变更：

- LinkedIn/X 规则的 server-computed validators 与回归；
- `settlementFor()` 优先跟随成功 supersession chain，否则选最新成功 settlement；单 settlement 历史数据行为不变；
- 没有新 ledger schema，没有新汇总轮询 endpoint。

### J4 — SHOULD screens（已实现，但未发布绑定）

- Memory cards + “The Mind cannot edit this memory” + provenance + why retained。
- Result / Credits & lineage：source → memory → draft → confirm → receipt。
- Proof drawer：Receipt / Journal / Anchor / Raw，主表面只显示截断证据，copy 是显式动作。
- Help 恰好 5 个双语 Q&A；Toast 与 timeline 共用 polite live announcement。

这些源码与静态合同测试已通过，但未经真浏览器渲染。如 10:30 前仍无法完成 J8 视觉门禁，不得将它们纳入发布候选；应按 Part M 使用可审计 `git revert` 退回 SHOULD 提交，不得硬标绿。

### J5 — Governed continuity evidence

只读分析录制的 canary JSONL（没有打开 live DB）得到：

- Sessions A/B 的两个 `creation.continue_work` 任务共用 alias fingerprint `dcc5d2120aea`；
- 两者都经该 alias 上的 `history_recovery` 结算；
- Continuum 记录的 transport contract 用 alias 定址 native conversation/history，因此证据支持“Session B 延续同一 alias-addressed native Minds conversation”；
- 记录中没有第二个、独立的 Provider conversation ID，所以不把 alias 之外的 Provider 身份说成已证明事实。

公开包和视频 caption 已使用这个有限定的叙述。

### J6 — Identity and video kit

- 两节点+连续 thread 的 SVG mark 与 Continuum wordmark。
- 亮/暗两个 1920×1080 SVG 与 PNG 封面；PNG 已维度验证并人工打开检查。
- 105 秒英文和原生 zh-Hans 单故事脚本、两份 SRT、不覆盖输出的 ffmpeg 脚手架。
- 没有 ffmpeg 与源录屏，因此没有声称视频已渲染。

## 4. 主动删减与未验证项

### 已删减（COULD）

- bell menu；
- Command-K；
- first-render entrance stagger。

原因：它们不提高 MUST 问题的理解度，且 Part B/J 要求 depth over breadth。

### 未验证（不可当作 PASS）

- Playwright J1–J10 真实浏览器旅程；
- axe-core 每个界面状态 0 serious / 0 critical；
- J8 真键盘遍历；
- 1280/390、亮/暗、en/zh-Hans 的 64 个真实截图单元；
- 900/390 真实渲染溢出与 zh 行高；
- 截图 DOM 文本泄漏扫描；
- 可视层级的强设计师审批；
- 目标安装、正式签名、实际部署与真实付费交付。

64 格账本位于 `docs/review-20260827/index.html`；每个未捕获单元都显式标记 `Not captured`，不用占位图像冒充证据。精确边界见 `docs/review-20260827/QA_RECEIPT.md`。

## 5. 场景与门禁证据

### Scene 1–3

- Scene 1: PASS，22 beats，`zeroSpend: true`。
- Scene 2: PASS，22 beats，`zeroSpend: true`。
- Scene 3: 最终 PASS，只读 ancestry，并显示 simulated/zero-cost disclosure。

Scene 3 有两次已保留的失败调用：

1. `pnpm demo:scene3 -- --latest` → usage failure；
2. `pnpm demo:scene3 --latest` → usage failure。

根因：Scene 3 ancestry 还必须获得明确 `--workspace`，原文档命令不可执行。最终通过的只读命令为：

```text
node scripts/demo-scenes.ts 3 --base http://127.0.0.1:8899 --workspace <scratch-workspace> --latest
```

`docs/VIDEO_SCRIPT.md` 已更正，`tests/demo-scenes.test.ts` 已增加防回归检查。Scene 命令的业务行为未修改。

### 最新完整门禁

```text
CI=true corepack pnpm check
```

实际结果：

- 项目结构与 registry: PASS，531 条形式路径；
- i18n parity: PASS，197 keys；
- 15 个 workspace 构建：PASS；
- TypeScript build/typecheck/tools typecheck: PASS；
- Secret Broker 本地构建与自检：PASS，`keyValuesRead: 0`, `networkCalls: 0`；
- Desktop build: PASS，只写 `apps/desktop/dist/Continuum.app`，没有安装；
- package tests: 977/977，15 suites；
- root tests: 225/225，13 suites；
- 总计：**1202 passed / 0 failed / 0 skipped / 0 todo**；
- 首次 binding check 的最后元数据检查诚实拒绝了旧 `docs/STATUS.md`，因此该次命令总 exit code = 1。这个失败被保留，没有被包装成 PASS。
- 随后运行 `CI=true corepack pnpm status:generate`，它再次执行完整根门禁并成功生成 `docs/STATUS.md`：`PASS, 1202 tests`。

状态收据、本文件和 registry 将作为同一 landing commit 落地；然后仍需在该 final HEAD 上重跑 `CI=true corepack pnpm check`。该最终运行完成前不得说 K1 已绿。

### 曾发现并修复的门禁缺陷

1. 新文件未进 registry → 重新生成机器 registry；
2. 两个新 docs 目录未进 Project Structure → 补充显式地图与 README；
3. registry 在 README 进 Git 后 stale → 再生成并小提交；
4. 严格 tools typecheck 发现 contrast 测试类型不完整 → 显式 RGB/token 类型修复；
5. Colophon Seal review packet 拒绝 4 个 Studio 集成文件的 hash drift → 核对 Seal 核心/验证器逐字节未变后，只做 `0.2.20` 集成重冻结；78 个 manifest 条目 0 drift；仍为 `independent_review: not_performed`, `production_security_approval: false`。
6. 第一次 final-HEAD check 在构建前拒绝 machine registry：`NOON_REVIEW.md` 由 untracked 进入 landing commit 后，registry 中的 Git 状态字段不再一致 → 在已跟踪状态下重新生成 532 条 registry，再做 STATUS landing；该次命令 exit 1 被保留。

## 6. K1–K7 验收矩阵

| criterion | status | evidence / gap |
|---|---|---|
| K1 final-HEAD verify, scenes, frozen diff | IN PROGRESS | scenes PASS，冻结 diff PASS，1202 tests PASS；等待 final STATUS landing commit 后的重跑 |
| K2 <=6 actions; narrative + elapsed <=500ms | CONTRACT_VERIFIED / BROWSER_UNVERIFIED | 流程设计 <=6，500ms repaint 与无裸 spinner 受源码测试约束；未做浏览器计时 |
| K3 i18n parity; no hardcoded UI strings | PASS IN SOURCE SCOPE | 197/197 keys；views/components 启发式+手工源码审查通过 |
| K4 axe, keyboard, contrast | PARTIAL | contrast 计算 PASS；键盘合同 PASS；真键盘与 axe 未运行 |
| K5 screenshot leak scan | PARTIAL | 主 ViewModel 降敏扫描 PASS；截图 DOM 扫描未运行 |
| K6 themes/languages/widths render | NOT VERIFIED | 64 格账本存在，真实截图 0/64 |
| K7 hierarchy review | SOURCE REVIEWED / VISUAL UNVERIFIED | 见 Part L 逐屏回答 |

## 7. Part L 自我审查

答案状态使用 `YES_BY_SOURCE`、`NO`、`RENDER_UNVERIFIED`；不把静态合同审查冒充截图审批。

### Working / timeline

- Would a strong designer approve the hierarchy? **RENDER_UNVERIFIED**。源码只有一个主问题、一条纵向谱系、最多三个字号，但无截图审批。
- Does a new user understand it without documentation? **YES_BY_SOURCE / RENDER_UNVERIFIED**。裸 token 被完整句子替换，但未做新用户渲染测试。
- Does governance feel reassuring rather than bureaucratic? **YES_BY_SOURCE**。固定句“Continuum never sends twice; it recovers by reading, not resending.”是上下文，证明机械下沉 drawer。
- Does recovery feel supervised? **YES_BY_SOURCE / RENDER_UNVERIFIED**。等待→只读恢复→结算受确定性 timeline model 约束。
- Would a judge understand the value within seconds? **RENDER_UNVERIFIED**。这是本屏最大残余风险。

### Airlock / checks

- Would a strong designer approve the hierarchy? **RENDER_UNVERIFIED**。顺序是 outbound → checks → consequence → actions，但未浏览器验证 560px modal/390px sheet。
- Does a new user understand it without documentation? **YES_BY_SOURCE**。“What will leave”、server checks 与“Sent once. Never resent. Recovery is read-only.”同屏。
- Does governance feel reassuring rather than bureaucratic? **YES_BY_SOURCE**。所有阻塞行显示人话原因，不显示原始策略 token。
- Does recovery feel supervised? **NOT_APPLICABLE ON THIS SCREEN**；结果在 Working 继续。
- Would a judge understand the value within seconds? **YES_BY_SOURCE / RENDER_UNVERIFIED**。一次发送与服务端确定性检查是顶层内容。

### Preflight / mode strip

- Would a strong designer approve the hierarchy? **RENDER_UNVERIFIED**。五行、单层、没有日志墙，但无真实渲染证据。
- Does a new user understand it without documentation? **YES_BY_SOURCE**。Demo 明确零设置，Live 明确需确认才能离开。
- Does governance feel reassuring rather than bureaucratic? **YES_BY_SOURCE**。固定 5 行真相，修复命令下沉到“Set up Live Minds”。
- Does recovery feel supervised? **NOT_APPLICABLE**。
- Would a judge understand the value within seconds? **YES_BY_SOURCE / RENDER_UNVERIFIED**。DEMO/LIVE 模式条是持久真相，但需截图证明视觉权重。

### Today

- Would a strong designer approve the hierarchy? **RENDER_UNVERIFIED**。<=5 卡、每卡一 primary action、单问题，但无真实视觉审批。
- Does a new user understand it without documentation? **YES_BY_SOURCE / RENDER_UNVERIFIED**。why-next 是前置结算的完整句，空态就地教学。
- Does governance feel reassuring rather than bureaucratic? **YES_BY_SOURCE**。证明、config 和 inbox 不在主层。
- Does recovery feel supervised? **NOT_APPLICABLE BEFORE START**。
- Would a judge understand the value within seconds? **RENDER_UNVERIFIED**。信息架构指向该目标，但 5 秒理解必须由真屏验证。

### NO 的处理

没有将任何 `RENDER_UNVERIFIED` 静默改写为 YES。本轮的修复已完成 source/API/contrast/keyboard-contract 范围；真渲染缺口被切为发布门禁，而不是降低质量条件。

## 8. 文件与入口

- 用户从 `apps/web/studio/index.html` 进入 Studio，编排入口是 `apps/web/studio/js/main.js`。
- 视觉令牌：`apps/web/studio/styles/tokens.css`。
- 服务端真相：`packages/controller/src/platform-validators.ts`与 `apps/api/src/server.ts`。
- 双语文案：`apps/web/studio/i18n/`。
- 审查证据：`docs/review-20260827/`。
- 视频资料：`docs/video-kit-20260827/`。
- 项目结构与机器文件登记：`PROJECT_STRUCTURE.md`与 `docs/project-map/file-registry.json`。

相对 `pre-studio`，候选变更当前覆盖 98 个文件，6418 insertions / 74 deletions；绝大多数为加性 Studio、测试、双语字符串和审查资产。没有删除项目文件、用户数据、备份或归档。

## 9. 恢复、备份与发布边界

- 基线恢复点：annotated tag `pre-studio`（指向 Studio 前 HEAD `736f350`）。
- Studio 是加性路由，Console 仍是 `/` 默认入口。
- 最小回滚：使用可审计 revert 撤销 Studio 小提交，Console 保持可用；不使用 `reset --hard`、`git clean` 或删除数据。
- 此次是无数据迁移的加性实现，没有创建新的数据快照。原有外部恢复点仍由 `BACKUP_POLICY.md`/`BACKUP_MANIFEST.md` 管理。
- 最终 HEAD 只在正式门禁完成后刷新 Git bundle；不改写 Moon staged manifest。
- `rc5-studio` 未创建：全部浏览器验收未完成时，创建该标签会将未验证候选误表述为通过 J8。

## 10. Moon 决定清单

这些项目互不阻塞；没有任何一项被偷偷当成授权。

1. **浏览器验收路径**：决定是否在 Moon 的浏览器中解除/allowlist 造成 `ERR_BLOCKED_BY_CLIENT` 的扩展，然后执行 J1–J10 + axe + 64 格截图。建议：先只允许 `http://127.0.0.1:8899/studio/`，不登出、不清 Cookie/会话。
2. **SHOULD 发布去留**：如 10:30 门禁仍不可绿，按 Part M 退回 SHOULD commit；如渲染验收成绿，可保留。建议：严格执行 Part M，不根据静态测试破例。
3. **`rc5-studio` 标签**：只在 J8 最终 HEAD 门禁完成后创建。
4. **视频渲染**：录制 95 秒主体素材并决定字幕/主题；已有脚手架不覆盖任何现有输出。
5. **Moon 五个签名位**：仍为空，继续由 Moon 本人填写。

## 11. 独立审查与限制

- `independent_review: not_performed`
- 同一 Codex 上下文中的重新审查只是 self-review，不写成独立审查。
- 没有部署、安装、发布、付费、Minds 调用或外部写入。
- 本地 root gate 只证明它的实际覆盖；不证明真浏览器 UX、安装产物、签名、部署或付费交付。

## 12. [CONTEXT CHECKPOINT]

- `task_id`: `CONTINUUM-STUDIO-DESIGN-BUILD-V1`
- `original_request`: 按 v1 规格设计、实现、测试并准备 Continuum Studio，严守 D-019..D-022 安全边界。
- `current_objective`: 落地 final STATUS，重跑 final-HEAD 门禁，刷新 Git bundle，保留未验证的浏览器门禁为显式缺口。
- `current_phase`: `J8 BINDING GATE`
- `completed_work`: J0–J6；J7 的 source/API/contrast/leak-model 部分；J8 scenes/build/type/test/listener 部分。
- `current_architecture`: Native ESM Studio + existing local API/projections + server validators + additive Console link。
- `user_decisions`: 规格 v1、付费冻结、live 禁止、Console 默认、深度优先。
- `pending_decisions`: 见第 10 节。
- `changed_files`: 相对 `pre-studio` 98 个；精确清单由 Git diff 与 machine registry 给出。
- `commands_executed`: baseline/full gates；scenes 1–3；Studio 定向 Node/Vitest 测试；API scratch 启停；只读 SQLite 检查；listener 检查；desktop/Broker 本地 build。
- `test_results`: 当前最新 `status:generate` 完整门禁 1202/1202；final-HEAD metadata 门禁待 landing commit 后复测。
- `known_defects`: 授权浏览器本机页被扩展阻止；Scene 3 旧文档参数已修复。
- `known_risks`: 无真渲染 hierarchy/axe/keyboard/responsive/leak-screenshot 证据；SHOULD 不可在此状态下发布绑定。
- `current_repository_state`: branch `continuum/creative-continuity-rc1`；Moon staged manifest 保留；生成 STATUS 待更新。
- `next_exact_action`: landing commit → final check → Git bundle。
- `context_integrity_event_count`: `0`
