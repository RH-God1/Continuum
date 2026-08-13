# Continuum 现场授权包（LIVE AUTHORIZATION PACKAGE）

> document_id: CONTINUUM-LIVE-AUTHORIZATION-20260813
> task_id: CONTINUUM-TRUE-LANDING-20260813
> status: AWAITING_OWNER_DECISION — 本文件不授权任何操作；每一步都需要所有者单独、明确批准
> external_effects_performed_by_this_document: NONE

本轮工程实施（单发送者关闭、Store 恢复权威、八 finalizer、Runner 进 API、
CLI/收件箱、崩溃冒烟）全部只发生在工作树与一次性数据库上。以下六步是把它
接到真实系统所需的**全部**剩余变更，按依赖顺序排列；每步给出前置、精确输入、
命令、验证与回退。未获批准的步骤不会被执行。

## 当前不变基线（执行任何步骤前必须复验）

- live DB：`/Users/r/Documents/ChatGPT/香港黑马/data/live/continuum.sqlite`
  SHA-256 `8f9f046be260ae54163c22cef6031f32733bf49f869ce0fa927fc4945bd19464`
- live Anchor：`/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`
  SHA-256 `7fe372f9cc8383b5639e01b343a6b1680ef3b2862b352cd5a70e936493cfbf2f`
- 经验证恢复点：`CONTINUUM-TRUE-LANDING-20260813-20260813-034255-85c00158`
  （收据：`/Users/r/Backups/Continuum/Continuum（备份-可逆恢复点-非合规）__20260813-034255__CONTINUUM-TRUE-LANDING-20260813__85c00158/manifest/BACKUP_RECEIPT.md`；
  已做字节级恢复演练；标记 NON_CONFORMING，只作恢复材料，不作合规基线）
- 若任一哈希与上述不符：停止，重新建立恢复点，重新提交本包。

## 第 1 步：live 影响谱系修复（append-only）

- 内容：对 live v13/v4 对执行既有修复工具，补齐三条缺失的 managed impact
  relationship（`ime_f26c3e3f…`、`ime_e2c48bd9…`、`ime_913d5264…`），同一事务
  内追加 Anchor checkpoint。工具已有 22/22 测试与四点故障注入证明（失败时两
  文件哈希不变；重复执行零写入）。
- 前置：新的会话内 `pnpm check` 绿；上方基线哈希复验一致。
- 回退：从恢复点 `85c00158` 成对恢复 DB+Anchor（收据内含精确步骤）。
- 授权语句样例：「批准第 1 步：对 live 对执行影响谱系修复」。

## 第 2 步：live Schema 14 / Anchor v5 迁移

- 内容：`pnpm schema:migrate`（工具要求显式 `--confirm-verified-recovery-baseline`）
  把修复后的 v13/v4 迁到 v14/v5；迁移与 Anchor 升级在同一多库事务；预检失败
  即零字节变更（收据中的隔离演练已证明该失败关闭行为）。
- 前置：第 1 步完成并 reopen 验证 `verified`；迁移前重新计算并记录两文件哈希。
- 验证：close→reopen `verified`；`journal-anchor:verify` 通过；旧能力回归
  （v13 兼容读、legacy audit 查看）。
- 回退：从第 1 步完成后的新恢复点成对恢复（执行前必须先建立该点）。

## 第 3 步：正式构建并安装两个 Bundle

- 内容：`pnpm desktop:build` 从 Authoritative Root 构建 → 写 Build Identity
  Record → `pnpm desktop:install`（更新 `/Users/r/Desktop/Continuum.app`）→
  启动、交互、停止、重启验证 → 确认两个 Bundle 除 role/location 外身份等同。
- 说明：源码含 Schema 14 感知，因此安装必须与第 2 步作为同一 rollout 决策
  （设计 §15：不得把新源码单独装到未迁移 runtime）。
- 回退：恢复点内含两个 Bundle 的字节快照。

## 第 4 步：安装新 Secret Broker 并重绑 Keychain ACL

- 内容：`pnpm secret-broker:build` → `pnpm secret-broker:install` →
  `pnpm secret-broker:verify`。重建吊销签名绑定 ACL，需要你在 macOS 原生
  对话框里重新批准一次；每次 `channel.execute` 此后要求 Device Owner
  Authentication。
- 前置：native 测试 30/30 已过；此步之后 `keyValuesRead` 仍应为 0。

## 第 5 步：只读 GET canary（零消耗）

- 内容：`node scripts/live-minds.ts doctor`（mind.get / balance / history，
  全部 GET）。证明 Broker 链路、身份与 alias 可达；不产生 Cognition 消耗。
- 验证：doctor 输出 `outcome: ok`；Minds 审计日志零新增付费行。

## 第 6 步：单次付费 POST canary（cap=1）

- 内容：所有者在启动 API 前设置 `CONTINUUM_MINDS_PAID_ATTEMPT_CAP=1`，用
  `node scripts/live-minds.ts task --request-stdin < request.json` 提交一个
  非私人 synthetic `probe.native_recall` 任务，在本终端输入
  `SEND <末12位摘要>` 确认；API 内 Runner 执行恰好一次发送，之后 GET 恢复
  直至结算；随后把 cap 归零。
- 前置：第 1–5 步全部完成；余额观测 ≥ 安全下限。
- 验证：Task Inbox 出现结算卡；`reconcile` 读到用量窗口变化；再次重启 API
  后 `message.send` 计数不变（本地冒烟已证明该矩阵，此处是真实面的单点复证）。
- 成功后的最高声明：`LIVE_PATH_PROBED`（单点可用性），不构成可靠性或
  正式付费上线声明（那仍需设计 §18.7 的预注册评测协议与费用真相门）。

## 明确不在本包内

真实私人记忆入库（保留期/静态加密决策门未过）、正式付费用户开放
（逐笔费用证据或成本吸收模型二选一，均未成立）、多实例共享 credential 拓扑、
生产部署/发布。
