# @continuum/worker

常驻注意力扫描进程。这个目录曾经是一个刻意留空的占位说明；进程在
2026-08-08 落地，本文件当时没有跟上，现已更正。

## 它是什么

最小的、能诚实称为 Worker 的东西：打开与 API 相同的权威库，跑有界的确定性
pass，并且**只经与人手点击同一道 Proposal Gate** 写入。

它**不是**让 Mind 自行运行的地方。扫描器除注册的注意力规则外不产生任何自己的
提案，它发出的每张卡片都必须能由这些规则重新推导——门会重新推导并拒绝其余。

| 文件 | 职责 |
|---|---|
| `src/bin.ts` | 进程入口（`continuum-worker`），只调用 `main()` |
| `src/main.ts` | 环境配置（失败关闭）、开库、拒绝在非 `READ_WRITE` 上运行、首轮立即执行、SIGTERM/SIGINT 优雅停机 |
| `src/scanner.ts` | 有界扫描：确定性 pass、latch 停止、硬上限、最小间隔、unref 定时器、错误上报不抛出 |

## 运行

```bash
corepack pnpm worker:start
```

必需环境变量（缺一即退出 2 并说明原因）：

| 变量 | 说明 |
|---|---|
| `CONTINUUM_DB_PATH` | 权威 SQLite 绝对路径，必须已存在 |
| `CONTINUUM_JOURNAL_ANCHOR_PATH` | **必填**。见下方「为什么锚点不是可选的」 |
| `CONTINUUM_WORKSPACE_ID` | 一个或多个 `wsp_` 身份，逗号分隔 |
| `CONTINUUM_OPERATOR_USER_ID` | `usr_` 身份 |

可选：`CONTINUUM_WORKER_INTERVAL_MS`（默认 300000，最小 1000）、
`CONTINUUM_WORKER_MAX_PASSES`、`CONTINUUM_EXPORT_ROOT`。

## 为什么锚点不是可选的

扫描器会写入。没有附上锚点的写入推进日志头却不推进锚点，于是所有者下一次
带锚点开库就得到 `READ_ONLY_INTEGRITY_FAILURE`，桌面拒绝一切写入，启动器
建议从备份恢复——一个变量没设，换来一个被锁死的数据库。这条路径在
2026-08-08 实测复现过。**不能证明自己的写入已被锚定的写入方，不允许写入。**

## 边界

无网络路径，不读 API Key，不消耗 Cognition。它可以持有与 API 相同的适配器
注册表，以便对账已发生的效果，但不能发起效果：任何真实动作都需要所有者确认。

## 尚未实现

进程守护与重启策略、服务注册、开机自启、告警、任务调度、持久卷、升级编排、
部署回滚、灾难恢复。见 `docs/LIMITATIONS.md` 第 3 条。
