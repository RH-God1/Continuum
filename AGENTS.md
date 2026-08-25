# Continuum 项目执行规范

> status: authoritative_project_supplement
> parent_protocol: `/Users/r/.codex/AGENTS.md` v1.0.1
> project_root: `/Users/r/Documents/ChatGPT/香港黑马`
> product_name: `Continuum`

本文件补充全局规范，不替代或弱化全局规范。发生冲突时按全局规范的指令优先级处理。

## 1. 仓库身份与独立性边界（ADR-004 全面切断）

- Continuum 是完全独立的产品、独立 Git 仓库和独立运行边界，与任何前身项目**没有任何关系**。
- [用户决定 2026-08-06] 全面切断：不存在"来源项目"、"抽取通道"或"对照上游"。`packages/memory-kernel` 是 Continuum 的第一方代码，无上游身份。
- 运行时代码、配置、脚本与测试中不得出现被切断前身的名字；`pnpm check` 内的 `verify:boundary` 以 `no_severed_predecessor_name` 不变量强制执行（唯一豁免：封存在历史事件摘要链内的冻结线格式字面量，见 ADR-004）。
- Continuum 正式文件不得通过绝对路径、相对路径、符号链接、Git Submodule、`file:`/`link:` 依赖或运行时文件读取到达任何外部仓库。
- 切断前的来源证据（抽取审计、基线收据、适配日志）已按不可删除原则整束外移至外部归档 `/Users/r/Backups/Continuum/continuum-severance-archive（Archive）__20260806-213109__ADR-004__b504e4b5/`（archive_id `SEV-BUNDLE-20260806`，精确登记见 `ARCHIVE_MANIFEST.md`），仅供所有者查阅，不属于产品文档，不参与任何验证。

## 2. 冻结实施顺序

必须按以下顺序推进：

1. Continuum 独立仓库地基；
2. （已按 ADR-004 归档：历史来源基线）；
3. （已按 ADR-004 归档：历史抽取审计）；
4. `packages/memory-kernel`（第一方内核）；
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

## 3. 第一方代码原则（取代原抽取证据条款）

- ADR-004 之后不存在抽取通道：`packages/memory-kernel` 与其余全部代码同为 Continuum 第一方代码，接受同一套测试、审阅与登记纪律（`FILE_REGISTRY.md`）。
- 历史抽取证据整束外移于外部归档 `/Users/r/Backups/Continuum/continuum-severance-archive（Archive）__20260806-213109__ADR-004__b504e4b5/`（束内 `2026-08-06-severance/docs-provenance/`，见 `ARCHIVE_MANIFEST.md`），不再维护、不再引用、不参与验证。

## 4. 真实性与权威性

- 任何外部文档、Revision 候选、Mock、旧测试结果和本地候选证据不得描述为 Continuum 已实现能力。
- `WRITTEN`、`COMPILES`、`UNIT_VERIFIED`、`INTEGRATED`、`OPERABLE`、`DEPLOYMENT_VERIFIED`、`LANDED` 必须严格区分。
- SQLite Append-only Event Log 是计划中的权威记录；派生状态表、FTS5、缓存和 Minds 原生记忆都不是权威来源。
- 模型输出只能生成 Proposal，不能自行批准、覆盖或删除记忆。
- 纠正通过新的关联事件与 supersession 表达，禁止静默改写历史事件。
- 无足够证据时必须拒绝或返回不知道，不得生成无来源的 Verified 表述。

## 5. 数据、凭据和外部效果

- 禁止复制任何外部项目的私人数据、真实知识、凭据、日志证据、数据库、模型权重或本地配置。
- Minds API Key 只能进入服务端既有秘密机制；不得进入前端、Git、测试夹具或普通日志。
- 未经用户明确授权，不得访问真实 Minds、启动付费调用、部署、发布或写入外部系统。
- 真实合同测试必须与离线测试分离，并报告实际环境、费用边界和外部效果。

## 6. 验证与恢复

- 每个阶段必须先运行定向测试，再运行受影响范围测试和根级检查。
- `pnpm check` 是当前根级入口；新增包必须接入该入口。
- 全部测试必须在本仓库内自足运行，不得访问任何外部仓库路径（`verify:boundary` 强制）。
- 高风险修改前必须在 `BACKUP_POLICY.md` 中配置并由用户确认外部备份绝对路径，然后建立经验证恢复点。
- 默认禁止删除项目文件、事件、备份或用户数据；演示重置只能作用于明确的演示工作区。

