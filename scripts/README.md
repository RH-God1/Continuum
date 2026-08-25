# Continuum Scripts

本目录只保存仓库级操作入口。脚本不应绕过 Controller、Gate、存储完整性或外部效果
门禁。

| script | command | purpose | side effects |
|---|---|---|---|
| `check.ts` | `pnpm check` | 结构、仓库边界、根级测试，以及 contracts→colophon→colophon-seal（含 corpus/Oracle/P1—P8）→分离进程 verifier→storage/controller/API 等逐包 typecheck/test/build 总门禁 | 生成包 `dist/`；无网络 |
| `verify-project-structure.ts` | `pnpm verify:structure` | Git inventory、正式路径、v0.1/v0.2 Seal 规范与关键启动路径失败关闭验证 | 无 |
| `verify-repository-boundary.ts` | `pnpm verify:boundary` | Git 根、Submodule、symlink、外部路径、依赖和命名边界 | 无 |
| `run-root-tests.ts` | `pnpm test` 的第一段 | 将发现结果解析为具体文件后运行根级 Node tests | 无 |
| `lib/test-inventory.ts` | 内部库 | 发现并排序根级测试；空或不可读目录失败 | 无 |
| `lib/sqlite-verification-snapshot.ts` | 内部库 | 用 SQLite backup API 建立一致性临时副本，让 Anchor verify 不修改源库 | 仅 `.agent-tmp`，结束时清理 |
| `generate-status.ts` | `pnpm status:generate` | 真实重跑 `pnpm check` 后生成 `docs/STATUS.md` | 修改生成文档 |
| `generate-capability-docs.ts` | `pnpm docs:capabilities` | 从 Controller typed registry 生成能力文档 | 修改生成文档 |
| `journal-anchor.ts` | `pnpm journal-anchor:bootstrap`／`verify` | 建立或复验本地主库的仓库外 Journal Head Anchor | 仅本地 SQLite；bootstrap 会修改主库与新锚点 |
| `live-minds.ts` | 直接 `node` 执行构建产物依赖 | 真实 Minds doctor／introduce／capture／recall／continue／attention／reconciliation／settle-unknown 操作面；网络统一经原生 Broker | doctor 仅 GET；settle-unknown 只读 history、经两步精确摘要确认后无消费收养已付回复；其他命令只在持久准入和精确同意后使用 Broker 外部效果通道 |
| `build-secret-broker.ts` | `pnpm secret-broker:build` | 构建 Swift Broker／ACL 工具、hardened-runtime ad-hoc 签名、签名验证和无网络自检 | 只写 `apps/secret-broker/dist`；不读 Key、不联网 |
| `install-secret-broker.ts` | `pnpm secret-broker:install` | 原子安装 Broker、三份无 Key client、受限 Shell 兼容入口与 LaunchAgent；精确清理旧生成客户端 | 写用户 Library；不改 ACL、不启动服务 |
| `verify-secret-broker.ts` | `pnpm secret-broker:verify` | 验证权限、签名、Socket、ACL、Codex/Claude MCP、Shell 兼容入口、任意进程拒绝、预检和降敏 | 只读；安全等待 launchd 恢复；不输出 Key |
| `demo-scenes.ts` | `pnpm demo:scene1`／`demo:scene2`／`demo:scene3` | R3 W5a 可运行场景分发：1 委托 `creator-demo-dry-run.ts`（确定性引擎、零消耗、已披露）；2 委托同一脚本的 `--scene 2`（自主准备 + 人工确认 + 拒绝 beat + 重启）；3 委托 `ancestry.ts` | 与被委托脚本相同 |
| `creator-demo-dry-run.ts` | `pnpm demo:scene1`／`demo:scene2` | dev 实例（`.agent-tmp`、端口 8791、模拟传输）上的完整弧线；`--scene 2` 以 `--with-followups` 播种并断言自主准备的每个 beat | 只写 `.agent-tmp`；零 Broker、零消耗 |
| `creator-demo-seed.ts` | 由 dry run 调用 | 经 note capture + review APPROVE 播种演示记忆；`--with-followups` 另以人类身份声明授权 grant、禁止约束与两条 standing authorization | 仅 HTTP 到 dev 实例 |
| `dev-instance-main.ts` | 由 dry run 调用 | 模拟传输的 dev API 实例；`--followup-grace-ms`／`--followup-poll-ms` 控制自主准备时序 | 数据根必须 dev 作用域（`lib/dev-data-root.ts`） |
| `ancestry.ts` + `lib/ancestry.ts` | `pnpm demo:scene3 -- --workspace … --latest` | 给定任一输出 actionId，打印完整谱系：意图、精确出站记忆（版本+哈希）、payload/manifest 哈希、门裁决与人工确认回执、单次发送与结算、结果、**从未出站**的记忆、座席绑定（模拟／真实披露） | 七个只读 GET；零写入、零 Broker、零 SQLite |
| `lib/dev-data-root.ts` | 内部库（`dev-instance-main.ts`） | dev 实例数据根必须显式位于 `.agent-tmp/`、`data/dev/` 或 OS 临时目录；空值、仓库根与规范 live 路径一律失败关闭（2026-08-26 回归） | 无 |

## Journal Anchor

必须提供两个绝对路径：

```bash
CONTINUUM_DB_PATH=/absolute/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/continuum-anchor.sqlite \
pnpm journal-anchor:verify
```

`bootstrap` 只允许在已验证恢复点之后执行；package command 自动附加确认标志。
锚点必须位于主库目录之外且同文件系统。`verify` 以只读方式打开源主库／锚点，
通过 SQLite backup API 在 `.agent-tmp` 建立一致性副本，所有会重建 Projection 的
Store 检查只作用于副本；结束后清理副本，不访问网络。

## Live Minds

运行前阅读 `docs/MINDS_PROTOCOL.md`。脚本启动后先删除继承的旧 Key 环境变量，再经
Unix Socket 调用原生 Broker；只有 Broker 读取 Keychain，脚本、Shell 和 Node 进程
都不取得认证材料。Broker 或 ACL 缺失时失败关闭。`doctor` 只执行 `listMinds`、
`getMind` 和两次 `getCognitionBalance` GET，并且输出仅包含 Provider、认证方式、
HTTP 状态、错误码及非秘密 request／Mind 标识；两次余额不一致即失败。
所有会产生 Cognition 消耗的命令要求 `--consent-cognition-spend`；记忆出站还要求
绑定精确 Payload SHA-256 的 `--consent-memory-egress`。Adapter 只有在
WorkspaceOperatorBinding、MindsPrincipalBinding、每日上限、余额下限、出站摘要和
持久 STARTED 全部成立后，才为 `conversation.create`／`message.send` 生成不超过
十分钟且参数哈希绑定的 Broker 授权。

2026-08-07 通过操作者批准的本机启动边界完成一次 doctor 只读复验，三类 Adapter
读取均成功且余额观察未变；没有执行任何发送、continuation 或 Mind 状态修改。
