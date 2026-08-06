# Continuum

Continuum 是一个独立的连续性记忆产品。它计划把经过代码级审计的 Diel 通用记忆机制受控抽取到自包含的 `diel-memory-kernel`，再由 Continuum 自己的合同、控制器、SQLite 事件日志、Minds Adapter、API、Worker 和 Web UI 组成完整产品。

## 当前状态

`STEP_9_VERIFIED_AND_LIVE_MINDS_CONTRACT_VERIFIED_ONCE`

当前完成独立仓库地基、最新版 Diel 逐模块来源冻结、代码级抽取审计、可移植 SHA-256、严格 JSON／确定性 Canonical JSON／最小事件内核、Continuum Zod 合同、模型外记忆状态机、SQLite 只追加权威事件（Schema v3：主体系统持久化——gate 回执、模拟记录、注意力事件）、第一方 Minds HTTP 传输（ADR-003，依赖树零 UNLICENSED 第三方代码）、服务端 Minds Adapter（六任务 Alias）、Capture-to-Memory Controller、Step 7.5 原子完成交接、Step 8 冲突/纠正编排、Step 9 Grounded Recall、ADR-002 主体系统（泛主体 Proposal 信封、污点封顶策略、CAS+过期 gate、生成式能力清单）、Step 10 Continue Work（stub 主体全环路已在真实数据库验证，live 生成受双同意门禁）、Step 11 注意力台（注册规则 Worker、推送硬预算 7、TTL/复浮、驳回反馈排序 v1）、Step 12 本地采纳管线 + 127.0.0.1 API/Web 演示面 + 用量对账 + 置换环路本地半环。仓库自 Step 9.5 起进入 git 历史。测试与路径计数以生成的 docs/STATUS.md 为准（手写计数必然漂移）。

Source、Proposal、Memory、Evidence、Grounding、Simulation、Commitment 与 Reconciliation 合同已建立。已验证链路为 Source Capture → Minds 合同输出（深度验证前移）→ 原子 COMPLETED+Extraction 提交 → Proposed → Evidence Bound → Pending Review → 审批冲突准入 → Active / Conflicted → 人工裁决（KEEP / SUPERSEDE / MERGE / SPLIT，人工纠正落为 `manual` Source 的完整证据链）→ Grounded Recall（Nonce 绑定、防火墙、原子回执、重放与弃答）→ 精确重试与进程重启恢复。"完成审计已存而结果丢失"的窗口对 capture 与 conversation 均已结构性关闭并在每次打开时校验。2026-08-06 经用户授权完成首次真实 Minds 合同闭环（introduce 授权握手 → capture → 人工审批 → grounded recall → 重放 → 重开配对校验，Mind「Diel」）；范围仍是单 Mind/单 Workspace/单记忆，真实生产规模未验证。Continue Work、主动跟进、对账、API、Worker、Web UI、部署和演示仍未实现，不能据此声称完整产品已可运行、Minds 已在线或已部署。

## 不变量

- Diel 是只读来源，不是 Continuum 的运行时依赖。
- 不使用 Git Submodule、符号链接或本机 Diel 路径。
- 不复制整个 Diel，只抽取通过审计的最小代码和测试依赖闭包。
- 所有抽取必须可追溯到不可变 Commit 和文件 SHA-256。
- 模型输出只能提出记忆候选，不能自行批准权威记忆。
- 权威历史采用只追加事件；派生索引可以重建但不能取代事件日志。

## 当前可运行检查

```bash
pnpm check
```

它检查仓库结构、Git 根身份、跨仓库依赖边界、抽取文件字节身份、根级负向测试、Kernel 原测试、类型检查和构建。后续每个 Package 必须接入这个入口。

## 阅读顺序

1. `AGENTS.md`
2. `PROJECT_STRUCTURE.md`
3. `docs/ARCHITECTURE.md`
4. `docs/INVARIANTS.md`
5. `docs/DIEL_EXTRACTION_AUDIT.md`
6. `docs/DIEL_EXTRACTION_MANIFEST.md`
7. `docs/MINDS_PROTOCOL.md`
8. `docs/CLAIMS.md`
9. `docs/LIMITATIONS.md`
