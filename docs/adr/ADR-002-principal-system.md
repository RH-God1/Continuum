# ADR-002: 主体系统 —— 对称合同、不对称策略

> status: ACCEPTED
> date: 2026-08-06

## 决定

Continuum 不构建"Minds 集成"，而构建**主体系统（principal system）**，Minds
是它的第一个非人类租户。四条已批准的修正：

### 1. 泛主体 Proposal 信封（取代任何 Minds 专用提案类型）

只有一种 `Proposal` 信封：主体引用、能力引用、证据引用、幂等键、输入哈希、
协议/策略版本、投影游标。人类 Web UI 的按钮点击编译成与 Mind 提交**完全相同**
的类型；主体之间唯一的差别是策略画像：

- `human`：可在自己 Scope 内自批低风险动作；
- `mind`：什么都不能自批；
- `worker`：只能发出其注册规则声明的条目类型（确定性 AttentionItem Worker
  本身就是主体，其发出物携带 `ruleId`/`ruleVersion`）；
- `service`：内部服务，保守画像。

`PrincipalBinding.kind ∈ {human, mind, worker, service}`。一条代码路径、一套
审计词汇；未来加入任何新代理（Claude 会话、Codex Worker）是配置而非架构；
"将来要不要 AI Gateway 微服务"问题永久消解——不存在可抽出的 AI 专用层。

### 2. 污点（taint）现在进入证据模型

每个 Source/Memory/证据携带来源标签：`user_authored` / `system_derived` /
`external_untrusted`。真实威胁不是权限越级，而是**注入**：Mind 用合法权限执行
由攻击者控制的内容（邮件正文、粘贴文档）诱导的"技术上允许"的动作。策略按
污点封顶：证据集中含 `external_untrusted` 的提案，无论能力名义风险级别，
封顶为 `SIMULATION_ONLY` 或 `CONFIRM_REQUIRED`（由能力清单的 `taintCap`
声明）。v1 实现：污点由 `sourceType` 确定性推导（`manual`/`note` →
user_authored；`system` → system_derived；`chat`/`meeting`/`document`/
`external` → external_untrusted，含他人话语的类型一律保守向下），不改变已
上线数据库的存储格式；显式存储标签留给需要人工改判时引入。

### 3. CAS 新鲜度 + 决策过期进入第一道 Controller gate

提案在游标 T 的投影上推理、在 T+Δ 获批——执行必须 compare-and-swap：信封
携带 `basedOnProjectionCursor` 与其推理切片的 `sliceSha256`；相关切片前进则
裁决作废（`void_stale`），提案重新推导，绝不静默按已变化的世界执行。
`PolicyDecision` 带 `expiresAt`（义务里的 TTL）；回执记录执行时游标。这是
"演示里安全"与"用户六小时后才点批准仍然安全"的分界。

### 4. 生成式能力清单

能力清单是**发射源**而非说明书：一个类型化注册表常量同时驱动策略引擎的
gate 表、`docs/CAPABILITIES.md`（生成）、按能力展开的属性测试（禁止主体 →
FORBIDDEN；污点 → 封顶；幂等重放 → 恰好一份效果）。STATUS 由真实
`pnpm check` 输出生成。手工维护的元数据必然漂移——本仓库刚刚发生过
（README 与 ARCHITECTURE 状态口径、两个测试计数并存）。

## 裁决词与轴

线格式保留四个 verdict：`ALLOW`、`CONFIRM_REQUIRED`、`SIMULATION_ONLY`、
`FORBIDDEN`；它们由正交轴推导：效果域（memory_authority / external_egress /
simulation / attention）× 所需批准者（none / owner_human）× 可逆性
（reversible / compensable / irreversible），并附带义务（决策 TTL、速率上限、
渲染上下文哈希要求）。`SIMULATION_ONLY` 本身是对模拟空间的写入。

## 一并命名、后续实施的两项

- **置换测试（displacement test，Step 12 执行）**：只拿到有依据投影的全新
  Alias，在事实型任务上必须与老 Alias 行为不可区分。事实必须完全可置换进
  事件日志；风格与工作模式的积累允许留在 Mind 内、在监控的漂移界内——那才
  是原生持久性真正值得付费的部分。对账循环：探针 → 漂移事件 → 类型化纠正
  简报 → 复测 → 解决或轮换 Alias。轮换必须廉价、例行。
- **注意力预算（Step 11 执行）**：用户注意力是组织层真正消耗的稀缺资源。
  硬上限 5–7 张被推送的卡片，其余可查询但绝不推送；TTL 与陈旧衰减；卡片
  生命周期即事件（surfaced / viewed / dismissed / snoozed / acted）；驳回与
  暂缓回流进版本化的确定性排序规则；已确认动作的回执记录渲染上下文哈希——
  "用户批准时屏幕上是什么"必须是可回答的审计问题。

## Step 10 序列修正

先用脚本化 stub 主体跑通整个环路（零消耗、全套测试覆盖），然后三主体实验：
同一延续任务由 (a) 确定性 stub、(b) 只拿有依据投影的无状态模型、(c) 持久
Mind 分别执行，对比草稿、成本与事实保真度——在 Step 11–12 承诺依赖之前，
给 Minds 持久性一个**测得的**价值，同时充当首个置换基线。
