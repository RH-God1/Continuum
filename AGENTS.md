# Continuum 项目执行规范

> status: authoritative_project_supplement
> parent_protocol: `/Users/r/.codex/AGENTS.md` v1.0.1
> project_root: `/Users/r/Documents/ChatGPT/香港黑马`
> product_name: `Continuum`

本文件补充全局规范，不替代或弱化全局规范。发生冲突时按全局规范的指令优先级处理。

## 1. 仓库身份与 Diel 边界

- Continuum 是独立产品、独立 Git 仓库和独立运行边界。
- [用户决定 2026-08-06] 目标是 **Continuum for Minds**，不是换名重建 Diel：只从 Diel 抽取经审计的能力与原则，其余按 Continuum 自身需要独立设计；开发不受"对齐 Diel"约束，并通过官方 Minds Builder API 与平台连接。
- Diel 仓库只能作为只读的代码来源和证据来源；不得由 Continuum 任务修改、暂存、提交、打 Tag、启动 Runtime 或写入状态。
- Continuum 正式文件不得通过绝对路径、相对路径、符号链接、Git Submodule、`file:`/`link:` 依赖或运行时文件读取返回 Diel 仓库。
- 允许在被 Git 忽略的 `.agent-tmp/<task-id>/` 中建立一次性、离线、只读来源副本，用于验证确定的 Diel Commit；该副本不得成为构建或运行依赖。
- 不得复制整个 Diel 仓库。只能在代码级抽取审计通过后，把最小依赖闭包写入 `packages/diel-memory-kernel`。

## 2. 冻结实施顺序

必须按以下顺序推进：

1. Continuum 独立仓库地基；
2. Diel 只读来源基线；
3. 代码级 Extraction Audit；
4. `packages/diel-memory-kernel`；
5. Continuum 记忆合同；
6. SQLite 事件持久化与重放；
7. Minds Adapter；
8. Capture-to-Memory；
9. 冲突与纠正；
10. Grounded Recall；
11. Continue Work；
12. Commitment 与主动跟进；
13. Native Memory Reconciliation；
14. Web UI；
15. 完整测试；
16. 部署、重启验证与演示。

不得在底层事件、合同、重放和审批语义成立前先实现会掩盖缺口的 UI。

## 3. 抽取证据

每个进入 `packages/diel-memory-kernel` 的源文件必须在 `docs/DIEL_EXTRACTION_MANIFEST.md` 登记：

- Continuum 目标路径；
- Diel 原始路径、Commit 与 SHA-256；
- 原始测试路径和本轮验证结果；
- 完整依赖闭包；
- 许可证/用户授权边界；
- 修改内容和原因；
- 语义是否保持；
- Continuum Adapter 与合同测试。

分类只能使用：`EXTRACT_UNCHANGED`、`EXTRACT_WITH_ADAPTER`、`REIMPLEMENT_MINIMAL`、`EXCLUDE`。没有实现文件和直接证据的能力不得进入抽取清单。

## 4. 真实性与权威性

- Diel 文档、Revision 候选、Mock、旧测试结果和本地候选证据不得描述为 Continuum 已实现能力。
- `WRITTEN`、`COMPILES`、`UNIT_VERIFIED`、`INTEGRATED`、`OPERABLE`、`DEPLOYMENT_VERIFIED`、`LANDED` 必须严格区分。
- SQLite Append-only Event Log 是计划中的权威记录；派生状态表、FTS5、缓存和 Minds 原生记忆都不是权威来源。
- 模型输出只能生成 Proposal，不能自行批准、覆盖或删除记忆。
- 纠正通过新的关联事件与 supersession 表达，禁止静默改写历史事件。
- 无足够证据时必须拒绝或返回不知道，不得生成无来源的 Verified 表述。

## 5. 数据、凭据和外部效果

- 禁止复制 Diel 的私人数据、真实知识、凭据、日志证据、数据库、模型权重或本地配置。
- Minds API Key 只能进入服务端既有秘密机制；不得进入前端、Git、测试夹具或普通日志。
- 未经用户明确授权，不得访问真实 Minds、启动付费调用、部署、发布或写入外部系统。
- 真实合同测试必须与离线测试分离，并报告实际环境、费用边界和外部效果。

## 6. 验证与恢复

- 每个阶段必须先运行定向测试，再运行受影响范围测试和根级检查。
- `pnpm check` 是当前根级入口；新增包必须接入该入口。
- 抽取后必须证明测试无需访问 Diel 原路径。
- 高风险修改前必须在 `BACKUP_POLICY.md` 中配置并由用户确认外部备份绝对路径，然后建立经验证恢复点。
- 默认禁止删除项目文件、事件、备份或用户数据；演示重置只能作用于明确的演示工作区。

