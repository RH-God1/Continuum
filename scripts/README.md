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
| `live-minds.ts` | 直接 `node` 执行构建产物依赖 | 唯一真实 Minds doctor／introduce／capture／recall／continue／attention／reconciliation 操作面 | doctor 仅 GET；其他命令可在精确同意后产生 Cognition／记忆出站 |
| `build-secret-broker.ts` | `pnpm secret-broker:build` | 构建 Swift Broker／ACL 工具、hardened-runtime ad-hoc 签名、签名验证和无网络自检 | 只写 `apps/secret-broker/dist`；不读 Key、不联网 |
| `install-secret-broker.ts` | `pnpm secret-broker:install` | 原子安装 Broker、三份无 Key client、受限 Shell 兼容入口与 LaunchAgent；精确清理旧生成客户端 | 写用户 Library；不改 ACL、不启动服务 |
| `verify-secret-broker.ts` | `pnpm secret-broker:verify` | 验证权限、签名、Socket、ACL、Codex/Claude MCP、Shell 兼容入口、任意进程拒绝、预检和降敏 | 只读；安全等待 launchd 恢复；不输出 Key |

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

运行前阅读 `docs/MINDS_PROTOCOL.md`。认证材料只从服务端进程环境读取，不从仓库
配置加载，不得作为命令参数、日志或聊天内容传递；缺失时失败关闭。`doctor` 只执行
`listMinds`、`getMind` 和两次 `getCognitionBalance` GET，并且输出仅包含 Provider、
认证存在性、HTTP 状态、错误码及非秘密 request／Mind 标识；两次余额不一致即失败。
所有会产生 Cognition 消耗的命令要求 `--consent-cognition-spend`；记忆出站还要求
绑定精确 Payload SHA-256 的 `--consent-memory-egress`。

2026-08-07 通过操作者批准的本机启动边界完成一次 doctor 只读复验，三类 Adapter
读取均成功且余额观察未变；没有执行任何发送、continuation 或 Mind 状态修改。
