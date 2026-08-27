# Colophon Seal 实现级审查包

> packet_version: `0.2.25-experimental`
> task_id: `CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810`
> prepared_at: `2026-08-10T17:17:05+08:00`
> refrozen_at: `2026-08-27T16:09:16+00:00`
> refrozen_by_task: `PHASE-H-20260828`（H0.3：提案引用治理边界、人工批准的提案驱动准备器；不触及 Seal 本体）
> implementation_status: `experimental_local_operable_assurance_v0_2`
> independent_review: `not_performed`
> independent_crypto_review: `none`
> production_security_approval: `false`
> deployment_status: `not_deployed`

> 0.2.25 重冻结（2026-08-28，Phase H · H0.3）：在 0.2.24 之上恰好一个钉定集成文件变更。`apps/api/src/server.ts`：连续性 pass 新增 `governingFor` 端口（解析器 applied 集，供提案 `reliesOn` 引用——H0 不变量 B）；`continuityAuthorizes` 同时承认创作者已批准的提案（其 standing `action.request` 本就由人工创建），否则「Yes, prepare it」永不触发准备器（H0 attempt-1 S0.3 暴露）。无新写路径、无 schema 变更（`2774d08d…` → `d5a8e3a4…`）。`independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。
> 0.2.24 重冻结（2026-08-27，Phase G2 修复）：在 0.2.23 之上恰好一个钉定集成文件变更。`scripts/check.ts`：0.2.23 引入的 P0 预建 `.agent-tmp` 任务父目录代码引用了未导入的 `mkdirSync`，使根门禁在启动时以 `ReferenceError` 失败关闭（提交 `3a80e79`/`68ab614` 之后的门禁从未真正运行——本次 `corepack pnpm check` 首次暴露）；本次只补回 `node:fs` 导入（`a61f715d…` → `88a09624…`），不改任何检查语义。其余十个钉定文件字节不变。`independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。
> 0.2.23 重冻结（2026-08-27，Phase G2）：在 0.2.22 之上恰好三个钉定集成文件变更。`apps/api/src/server.ts`：MD-1(b)（`/` 302 至 `/studio/#today`，Console 保持 `/index.html`）；G2 连续性层接线（附属只追加 `continuum-continuity.sqlite`、prepare 时解析并记录约束治理集、egress 候选返回 `governing`、结算后 Outcome/Proposal/Abstention pass、`/continuity` 路由经 loopback 使用既有门禁路由、被阻断 Outcome 的 result 拒绝与派生过滤、follow-up pass 仅对持有有效 Authorization 的 lane 触发、`/api/health` 增 `state/queues/lastRestartAt`）；`apps/api/src/main.ts` 只读取 `CONTINUUM_CONTINUITY_STORE_PATH`；`scripts/check.ts` 只在残留快照前预建 `.agent-tmp` 任务父目录（P0，检测不变）。权威 schema v14、Anchor、alias、单次发送语义逐字节未变；Seal 本体与验证器相对 `pre-elevation` 逐字节未变。`independent_review` 仍为 `not_performed`，`independent_crypto_review` 仍为 `none`，`production_security_approval` 仍为 `false`。
> 0.2.22 重冻结（2026-08-27，Phase E E2.3）：在 0.2.21 之上恰好两个钉定集成文件变更。`apps/api/src/server.ts` 只增加可选的确认挑战日志（`confirmationChallengeJournalPath`：独立 SQLite 文件、单表只追加、0600；未配置时行为与 0.2.21 完全相同）并让确认服务与注入时钟共用同一时间源（生产默认仍为墙钟）；`apps/api/src/main.ts` 只读取 `CONTINUUM_CHALLENGE_JOURNAL_PATH`（默认为权威数据库同目录 `continuum-challenges.sqlite`，`off` 关闭）。权威数据库 schema（v14）与 Anchor 语义逐字节未变；Seal 本体（`packages/colophon-seal`）与验证器（`apps/colophon-verifier`）相对 `pre-elevation` 逐字节未变。`independent_review` 仍为 `not_performed`，`independent_crypto_review` 仍为 `none`，`production_security_approval` 仍为 `false`；本次重冻结不代表任何审查通过。
> 0.2.21 重冻结（2026-08-27，Phase E E1.3）：在 0.2.20 之上恰好三个钉定集成文件变更。`apps/api/src/server.ts` 只增加 `GET /api/health`（四字段、只读、不唤醒 Runner）、任务投影游标分页（`task-projection-paging.ts`，派生不再止于最新 100 条）与 `followUpScanScope` 特性开关（默认 `default_workspace`，行为不变）；`apps/api/src/main.ts` 只读取 `CONTINUUM_FOLLOWUP_SCAN_SCOPE`（非法值拒绝启动）；`packages/storage-sqlite/src/store.ts` 只新增只读 `listBoundWorkspaceIds()`，无 schema 变更。Seal 本体（`packages/colophon-seal`）与验证器（`apps/colophon-verifier`）相对 `pre-elevation` 逐字节未变；Seal 步骤、工件合同、Gate/Anchor 语义均未改变。`independent_review` 仍为 `not_performed`，`independent_crypto_review` 仍为 `none`，`production_security_approval` 仍为 `false`；本次重冻结不代表任何审查通过。
> 0.2.20 重冻结（2026-08-27，Continuum Studio）：在 0.2.19 之上恰好四个钉定集成文件变更。`apps/api/src/main.ts` 只验证并注入同一 checkout 中非符号链接的 Studio 资产根；`apps/api/src/server.ts` 只增加失败关闭的 Studio 静态资产服务、明确 demo/live 预检视图，不执行 Broker 健康探测或付费效果；`apps/web/index.html` 只增加一个 Studio 入口及获准的主题持久化；`tests/web-accessibility.test.ts` 同步钉定该入口与“仅主题可持久化”边界。Seal 本体（`packages/colophon-seal`）与验证器（`apps/colophon-verifier`）相对 `pre-studio` 逐字节未变；Seal 步骤、工件合同、Gate/Anchor 语义均未改变。`independent_review` 仍为 `not_performed`，`independent_crypto_review` 仍为 `none`，`production_security_approval` 仍为 `false`；本次重冻结不代表任何审查通过。

> 0.2.19 重冻结（2026-08-26，RC1-R3-W4）：钉定文件 `apps/api/src/server.ts`、`apps/web/index.html`、`packages/controller/src/capabilities.ts`、`packages/controller/src/proposal-gate.ts` 因 W4 自主准备切片变更（新增 `preparation` 效果域与其服务主体自主车道、`creation.followup.prepare` 能力登记、`action.request` 无显式 scope 时采用适配器声明的效果范围、API 到期 pass／`GET /minds-tasks/prepared`）。Seal 本体（`packages/colophon-seal`、`apps/colophon-verifier`）逐字节未变；`independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.18, 2026-08-25, RC1 W4.1 身份轮).** 在 0.2.17 之上恰好
> 两个钉定文件变更，均不触及 Seal 本体：`apps/api/src/main.ts`（W4.1：组装
> 非秘密 build/runtime 身份视图——读取构建证据记录仅作展示、对自身入口字节
> 求 SHA-256；不含任何文件系统路径）与 `apps/api/src/server.ts`（新增可注入
> `identity` 选项并在 `/api/status` 原样返回，未提供时诚实为 null）。
>
> **Re-freeze notice (0.2.17, 2026-08-25, RC1 创作者卡片流轮).** 在 0.2.16 之上恰好
> 四个钉定文件变更，均不触及 Seal 本体：`apps/api/src/server.ts`（新增只读
> `/creator-cards` 派生视图路由与 result 路由的 simulation 回落）、
> `apps/web/index.html`（W3.3 四个演示表面：创作任务卡片收件箱、出站气闸、
> 成果与出站回执视图、Colophon 字幕页；Stub 迁往离线模拟室；共享耐久任务
> plumbing 参数化 taskVariant；`tests/web-accessibility.test.ts` 相应钉定新文案与参数化合同）、`packages/storage-sqlite/src/store.ts`
> （creation→simulation `resultRef` 回落、`getMindsTaskSimulationResultByActionId`
> 只读解析器、creation finalizer 兼容模板 v1 privateInput）。Seal 步骤、
> 工件合同与 Gate/Anchor 语义零变更；其余钉定文件逐字节未变。
>
> **Re-freeze notice (0.2.16, 2026-08-25, RC1 门禁轮).** 在 0.2.15 之上恰好一个
> 钉定文件变更（`scripts/check.ts`，`03321adc…` → `7b6d15bc…`），不触及 Seal
> 本体：所有者批准的 linked-worktree 门禁语义（`scripts/lib/gate-build-plan.ts`
> 自检 `.git` 形态推导构建步骤；worktree 下桌面构建证据结构性不可产出并以
> 机器可读记录宣告；成功时输出 `check_passed` + `desktopBuildEvidence` 门禁
> 回执；canonical 行为逐字节等价，W4.3 要求 `executed`）。Seal 相关步骤、
> 工件合同与回执语义零变更。
>
> **Re-freeze notice (0.2.15, 2026-08-25, RC1 基线轮).** 恰好一个钉定文件变更
> （`packages/storage-sqlite/src/store.ts`，`61abee2a…` → `696a300c…`），不触及
> Seal 本体：0.2.14 冻结之后，耐久 Minds 任务批次（2026-08-16 至 08-24 的提交与
> RC1 基线 `d07ee8e` 收入的在途 diff，store.ts 相对 `4bf0dd4` 共 +197/−11 行）
> 为 store.ts 增加了 `StoredMindsOperationalResult`／`StoredMindsGroundedResult`
> 读回类型、`getMindsTaskGroundedResultByActionId` 与 `resultRef` 的 grounded
> 回落，以及 Runner 领取的最少已试轮次轮转（`claimNextMindsTask` 公平排序）。
> 这些改动全部位于 Minds 任务权威与读回面；`colophon_seal_verifications`、Seal
> 核心与 Gate/Anchor 语义无一变更。其余 77 个钉定文件逐字节未变。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。
>
> **Re-freeze notice (0.2.14, 2026-08-16 凌晨，独立复审轮).** 恰好一个钉定文件
> 变更（`packages/storage-sqlite/src/store.ts`），不触及 Seal 本体：
> `conversation.grounded_recall` 的付费回答此前在整个产品里没有任何读回方——它
> 结算进 `grounded_receipts`，而投影的 `resultRef` 与 `/minds-tasks/:id/result`
> 都只查 `minds_operational_results`，于是所有者付了钱、回答躺在 `answer_json`
> 列里，而每一个表面都报「没有结果」。本次新增
> `getMindsTaskGroundedResultByActionId` 与 `resultRef` 的 grounded 回落（见
> docs/LIMITATIONS.md #165）。同轮改动的 `apps/api/src/minds-task-routes.ts`、
> `scripts/live-minds.ts` 与两个测试文件不在钉定集合内；`apps/web/index.html`
> **未**变更——读回信封刻意沿用 operational 记录的字段名，网页一行未改即可渲染。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.13, 2026-08-15 深夜，对抗复审后).** 在 0.2.12 之上又有
> 一个钉定文件变更（`scripts/check.ts`），其余四个钉定文件在同一轮对抗复审中再次
> 变更，均不触及 Seal 本体：(1) 修复收据现在与修复事务自己写下的那条 Anchor
> checkpoint 对账（该 checkpoint 记录了收据整行的摘要），收据字节由此从自证变为
> 外部锚定——复审指出，一旦其后再有任何门收据落库，原本的 {rows, tailDigest}
> 就不再覆盖它，攻击者可把修复「重新指向」所有者后来正常创建的主体；同轮还补上
> 「三条关系必须互不相同」与 simulation 序列连续性两处防御，并新增两个敌意用例；
> (2) `POST /minds-tasks/:id/result` 曾因落入控制分支的默认臂而真的执行
> check-once（一次耐久写入 + 唤醒 Runner + Provider 流量），现已显式排除；
> (3) 付费 POST 进行中拒绝 abort：暂停不能撤销已花的钱，而它触发的 abort 恰好会
> 让未知结算路径提前返回，留下「已扣费但只有 STARTED」的悬空；同时
> `recordDispatchUnknown` 不再被 paused／exhausted 抑制——「停止检查」不等于
> 「忘记钱已经出去」；(4) 关闭流程改为并行停 Runner 与停接新连接，`store.close()`
> 的异常也不再在 promise 结算后逃逸；(5) 收件箱游标分页（`beforeCreatedAt` +
> `beforeActionId`）与网页「加载更早」，此前第 51 条不可达；(6) `check.ts` 末尾
> 新增只读且恒 0 退出的已安装启动器报告。`independent_crypto_review` 仍为
> `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.12, 2026-08-15 夜).** 恰好四个钉定文件变更
> （`packages/storage-sqlite/src/store.ts`、`apps/api/src/server.ts`、
> `apps/web/index.html`、`tests/web-accessibility.test.ts`），来自任务
> `CONTINUUM-P0-P1-REPAIR-20260815` 对 49/100 验收所列两个 P0 的修复，
> 均不触及 Seal 本体、不改动 verify 语义、不触碰任何 Seal 表或路由：
> (1) **P0-1（权威账本自锁）**：历史 impact-lineage 修复的开机校验此前用
> 「全库只能有一条成功 note 收据、只能有两条 simulation 记录、日志头必须
> 仍停在修复当时」三个条件重新推导修复主体，于是所有者正常再记一条笔记或
> 再跑一次 Continue Work，下次启动就把库判为 READ_ONLY_INTEGRITY_FAILURE。
> 现在校验按修复收据**自己记录的**主体（receiptSequence + 因果记录 id）
> 逐条复算，值仍全部取自 live 行并与收据逐字节比对；游标改判为「确曾是
> 该 Workspace 链上的头」而不是「至今仍是头」。`store.ts` 侧本次唯一相关
> 改动是同一 bug 类的第三处：服务派生的单例控制事件（`preflight_waiting`）
> 的 occurredAt 不再当作身份，带 requestId 的用户命令仍照旧全量比对。
> (2) **P0-2（付费结果读不到）**：新增 `getMindsOperationalResultByActionId`
> 只读方法与 `GET /minds-tasks/:actionId/result` 路由，网页为已结算任务提供
> 「查看回复」与复制；结果按 `authorityEffect: 'none'` 如实标注，不冒充记忆。
> 同轮其余改动落在非钉定文件：Runner 的注意力阈值调度与 pause 中止、
> 修复提案的可裁决界面、冲突证据卡的浅色主题对比度（硬编码深色字面量
> token 化，网页测试新增计算对比度用例覆盖嵌套卡片）。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.11, 2026-08-15 傍晚).** 恰好三个钉定文件变更
> （`apps/web/index.html`、`apps/api/src/server.ts`、
> `tests/web-accessibility.test.ts`），来自同一任务的第二阶段，均不触及
> Seal 本体：(1) 「已保存的个性化解释」按 requestId 从绑定的 Preparation
> journal 只读回显 v2 记录的个人层（问题／临时陈述／记忆条数；准备记录
> 不可用时如实声明，绝不佯装零个人层——`server.ts` 在 explanations 列表
> 路由做只读 join，这是其本次唯一变更）；(2) 预算外可查询注意力卡片获得
> 网页表面：折叠渲染（推送预算仍是显示上限）但完全可操作，复用同一
> attentionCard 模板与服务端展示点击路径；(3)
> `tests/web-accessibility.test.ts` 相应钉定个人层回显与预算外卡片合同。
> 同轮非钉定变更：`packages/minds-adapter/src/broker-invoker.ts` 分通道
> 超时（读 35 秒／execute 150 秒，对齐原生所有者在场等待），由首次真实
> 付费投递（LIMITATIONS 158）的证据驱动。`independent_crypto_review` 仍为
> `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.10, 2026-08-15 下午).** 恰好三个钉定文件变更
> （`apps/web/index.html`、`apps/api/src/server.ts`、
> `tests/web-accessibility.test.ts`），来自任务
> `CONTINUUM-SERIOUS-PROBLEMS-REPAIR-20260815` 对 55/100 对抗审查最严重问题的
> 修复，均不触及 Seal 本体：(1) Personal Trust Lens 恢复个人层——问题输入、
> 当轮临时陈述与权威记忆勾选器回到 Ask Mind 面板（勾选数据来自新的只读
> `GET /minds-tasks/egress-candidates`，服务端对每条绑定逐字节复核），确认
> 网格改为从服务端披露对象逐项渲染个人层，移除硬编码的「0 条个人记忆」文案；
> (2) prepare 竞态防护：`TRUST_PREPARE_GENERATION` 使迟到的准备响应不能重绘
> 另一候选的确认区（授权竞态，不是外观问题）；(3) 浅色主题把 trust-shell／
> manifest 等八处硬编码深色 token 化——此前浅色下核心卡片正文对比度约
> 1.1:1，接近不可读；(4) 注意力回执改锚定持久桌面槽位并携带卡片标题，卡片
> 离场后回执仍可读；(5) 零消耗延续在未绑定 Mind 座席时返回稳定码
> `mind_seat_unbound` 并渲染首跑引导（免费目录读取即可完成绑定；这是
> `server.ts` 本次唯一的行为变更，另有为勾选器提供数据的只读候选列表路由
> 装配）。`tests/web-accessibility.test.ts` 新增两主题计算对比度、个人层
> 合同、回执槽位与代际防护钉定用例。Seal 实验室区域与只读 verify 语义均未
> 触碰。`independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查
> 通过。

> **Re-freeze notice (0.2.9, 2026-08-15 凌晨).** 恰好一个钉定文件变更（`apps/web/index.html`），
> 来自同一任务的对抗性审查修正，不触及 Seal 本体：(1) `renderTrustHistory` 兼容
> v1/v2 两代 Trust Lens 记录——首个结算的 v2 付费解释记录此前会在 boot 时抛
> TypeError 并把整个工作台替换为致命横幅；(2) 付费授权呈现网格改读服务端绑定的
> `presentation.preparationPreview.disclosure`（候选身份与指纹不再来自客户端全局
> 变量），披露文案如实声明本变体 0 条个人记忆；(3) prepare 对同一（候选,指纹）
> 复用稳定 requestId 以回放服务端 challenge 而不消耗容量，并在 CONFLICT/
> ALREADY_CONFIRMED 时失效重置；(4) confirm 拒绝按稳定原因码给出对应提示；
> (5) 注意力单击的非执行结果改走断言式错误通道；暂缓回执不再无条件承诺复浮。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.8, 2026-08-15 凌晨).** 恰好两个钉定文件变更，均不触及
> Seal 本体：`apps/web/index.html` 新增右下角固定工具组——页面章节导航
> （`aria-expanded`/`aria-controls` 披露语义，链接覆盖每个顶层 section）与
> 浅色/深色主题切换（`:root[data-theme="light"]` 完整浅色 token 组；九处硬编码
> 深色表面 token 化；切换只存在于内存并默认跟随系统偏好——页面零浏览器存储不变量
> 原样保留，全局 `doesNotMatch /localStorage|sessionStorage|indexedDB|caches/`
> 断言继续覆盖整页）。`tests/web-accessibility.test.ts` 新增自派生的导航覆盖与
> 主题语义钉定用例。Seal 实验室区域与只读 verify 语义均未触碰。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。
> 同一冻结内补充一处视觉验证发现的修正：`#page-nav-panel` 的显式 `display:flex`
> 会击穿 `[hidden]` 属性，导航面板默认展开；已加 `#page-nav-panel[hidden]
> { display:none; }` 并重新钉定哈希。

> **Re-freeze notice (0.2.7, 2026-08-14 下午).** 恰好两个钉定文件变更，均不触及
> Seal 本体：`apps/web/index.html` (1) 按能力目录把 `attention.view` /
> `attention.dismiss`（低风险、可逆、免审批）改为单击执行——单击内部仍先取服务
> 端展示、校验绑定并回显其哈希，仅移除针对免审批能力的中间确认对话框；回执从
> 笼统“已执行”改为精确语义（暂缓写明到期时间与自动复浮）；(2) 为 Colophon 胶
> 囊表单加入带中文标签的枚举选择器与行构建器（14 个内部枚举值全部可选，管道行
> 格式与解析合同不变）。`tests/web-accessibility.test.ts` 相应重写注意力两用例
> 为“单击不绕过服务端展示 + 精确回执”沙箱执行钉定，并新增枚举选择器覆盖用例。
> Seal 实验室区域与只读 verify 的 0-authority-writes 语义均未触碰。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.6, 2026-08-14 下午).** 恰好两个钉定文件变更，均为
> Trust Lens 付费路径迁移（`CONTINUUM-DELIVERY-ALIGNMENT-20260814`），不触及
> Seal 本体：`apps/web/index.html` 把 Ask Mind 付费解释从已被服务端 410 关闭的
> 同步 `/trust-lens/explain` 迁移到持久 Minds 任务协议（`/minds-tasks/prepare`
> 绑定当前公开面指纹并渲染服务端授权呈现；`/minds-tasks/confirm` 逐字回显
> confirmationToken、四个绑定哈希与权威头），同时移除该迁移后不再参与付费合同的
> 问题输入、记忆勾选与临时上下文控件，以及已无调用方的死代码
> `renderTrustExplanation`/`trustPointList`；Seal 实验室区域与只读 verify 的
> 0-authority-writes 语义均未触碰。`tests/web-accessibility.test.ts` 相应把旧
> 同步流钉定用例替换为持久任务协议钉定（指纹绑定、哈希逐字回显、退役端点零引
> 用、bearer token 不进入 DOM、新报告使既有授权预览失效）。
> `independent_crypto_review` 仍为 `none`；本次重冻结不代表任何审查通过。

> **Re-freeze notice (0.2.5, 2026-08-14 凌晨).** 恰好三个钉定文件变更，均为
> Minds 任务收件箱的 legacy 分区接通（`CONTINUUM-TRUE-LANDING-20260813` 续轮），
> 不触及 Seal 本体：`packages/storage-sqlite/src/store.ts` 新增 action-less v1
> 审计的只读列表 `listLegacyMindsInteractions`、把 managed-lineage 授权类别白名
> 单扩展到 durable-task creation 能力（修复任务流结算库在重开校验时被误报的缺
> 口，reopen 测试钉定）、并给 Minds 任务 revision vector 追加 legacy 审计头分
> 量；`apps/web/index.html` 在任务收件箱内渲染只读 legacy 分区（无任何控制按
> 钮）；`tests/web-accessibility.test.ts` 新增该分区的只读性与相位映射钉定
> 用例。Seal 表、Seal 路由、只读 verify 的 0-authority-writes 语义均未触碰。
> 另更正一处流程遗漏：0.2.4 重冻结在头部忘记把 `packet_version` 从
> `0.2.3-experimental` 提升，本次一并修正——版本号 0.2.4 视为已被该次未改头
> 部的重冻结消耗，本次直接使用 0.2.5。`independent_crypto_review` 仍为
> `none`，本次重冻结与既往一样不覆盖任何外部审查，只把审查目标移到当前字节。
>
> **Re-freeze notice (0.2.4, 2026-08-13 晚).** 本次重冻结来自耐久 Minds 任务
> 落地轮（`CONTINUUM-TRUE-LANDING-20260813`）。变更均为集成面而非 Seal 本体：
> `packages/colophon-seal`、`apps/colophon-verifier`、冻结规格与 conformance
> 向量的字节全部未变。改变的钉定文件是 Minds 任务协议的宿主集成
> （server/main/routes、storage schema v14 任务权威、controller gate/runner、
> web 收件箱、lock 文件等）。逐文件差异已按 Seal 集成合同复核：只读 verify
> 仍是 0 authority writes、Seal 路由与确认语义未被触碰、schema 演进未改动
> Seal 相关表。`independent_crypto_review` 仍为 `none`，因此本次重冻结与既往
> 一样不覆盖任何外部审查——它把审查目标移到当前字节。
>
> **Re-freeze notice (0.2.3, 2026-08-11 晚).** Exactly one pinned file changed
> since 0.2.2: `pnpm-lock.yaml`, because `zod@4.4.3` was added to the ROOT
> `devDependencies` so root operator tools/tests can consume the typed
> contracts schemas (live-conversation settlement round,
> `CONTINUUM-MINDS-LIVE-CONVERSATION-20260811`). No `packages/colophon-seal`
> source, spec, or other pinned byte changed in that round.
>
> **Re-freeze notice (0.2.2).** The source manifest below was re-frozen after the
> Continuum/Minds full-landing repair round. 19 of 78 pinned files changed; the frozen
> specification `COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`
> (`d40525a3…f010`) did **not** change, so the ADR-010 implement-then-review
> ordering still holds and no reviewed artefact was retroactively rewritten.
> Because `independent_crypto_review` is still `none`, this re-freeze
> invalidates no external review — it moves the review target from the
> pre-repair bytes to the repaired bytes. Any future named reviewer must be
> given this manifest, not either earlier manifest. The changed bytes are integration
> hardening: independent Workspace operator authority, exact Gate presentations,
> server-side two-step Ask Mind admission, schema-v13 projections, stronger root
> inventory/boundary checks, deterministic mutation vectors, bounded exhaustive-test
> timing, and their regression tests. The frozen cryptographic
> specification and Assurance Profile did not change.

## 1. 审查对象与顺序决定

本包是实现级审查输入，不替换或追溯改写实现前冻结的
`COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`。冻结规范 SHA-256 为：

```text
d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010
```

ADR-010 记录项目所有者随后作出的顺序决定：先建立真实、可运行、失败关闭的本地实验
Profile，再把精确源码、测试和限制交给具名密码学与实现审查。该决定允许实验实现，
没有批准 WebAuthn、COSE/SCITT、外部透明度、生产部署或商业/法律采用。

ADR-011 与 `COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md` 进一步冻结 A/N/D/T 正交保证、
外部使用门、Reject Coverage Matrix、P1—P8、Checkpoint lifecycle 与分歧隔离。
v0.1 规范继续保持上述精确摘要，v0.2 是显式 supplement，不追溯升级旧报告。

## 2. 当前真实运行边界

- `packages/colophon-seal`：严格 canonical JSON、域分离 framing、带盐 commitment、
  Ed25519 软件实验签名、角色/主体/密钥状态策略、RFC 9162 风格 Merkle、Checkpoint、
  Transparency Receipt/Status Snapshot schema、纯数据 Bundle、逐属性 Verifier，以及
  N0—N3、D0—D4、T0—T3 和外部使用门；
- `packages/colophon-seal/conformance`：24 个版本化向量、19 行精确 Reject Coverage
  Matrix；只有 normative/oracle/adversarial provenance 定义 conformance；
- `src/oracles.ts` 与属性/fuzz 测试：独立编码结构的 Canonical/Commitment/Merkle/
  Inclusion/Checkpoint/Supersession Oracle、P1—P8 和结构感知失败关闭；仍是同仓库 D2；
- Non-equivocation input：Bundle 外固定 policy digest，k-of-n Witness/Public Anchor、
  Monitor 和 control-boundary 去重；安全 Producer 先验完整 Bundle、operator signature
  与 consistency proof，再推导并签名所有 protected anchor fields；
- `apps/colophon-verifier`：Bundle 与 Trust Store 分文件、无网络、无 SQLite、无私钥的
  进程分离 CLI；可选第三个 canonical input 文件提供 Witness/Anchor 证据。它复用同一
  核心，**不是独立实现或独立审查**，当前 T0；
- Controller/Gate/API/Web：只读 verify 为 0 authority writes；只有非 `FAIL` 结果可以
  prepare，并在精确二次人工确认、TTL 与 Project Slice CAS 后导入；
- SQLite v11 首次加入 Seal 观察；当前 Schema v13 继续原子保存完整纯数据 Bundle、报告、
  摘要、Gate Receipt 和 Journal Anchor，不保存 Trust Store 公钥或任何私钥；普通 API
  列表不返回 Bundle；
- 当前 live `data/live/continuum.sqlite` 是干净切换后的 v13 活动对；切换前 v12 对只读
  归档，精确证据见 `docs/LIVE-V13-CUTOVER-EVIDENCE-2026-08-11.json`；
- 本轮只对 Minds 公共 Bazaar 执行无凭据 GET；没有需凭据的 Minds 消息或 Cognition
  消耗，也没有 Circle/Equip、付款、外部发布或部署。
- 当前实际保证程序固定 D2/T0/review `none`，三个 external gate 都会列出真实 blocker，
  `production_status=experimental`、`production_security_approval=false`。

## 3. 本轮对抗性自审已修复项

1. 禁止 locale-aware 排序进入 Seal/Anchor 摘要；统一使用原始 UTF-16 代码单元顺序。
2. canonical JSON 拒绝非 safe integer、非法 Unicode、BOM、非精确 UTF-8 canonical bytes。
3. 对对象输入同样执行 4 MiB Bundle 上限，并限制对象、证明路径和叶数量。
4. 所有披露 Claim 必须与 selected Claim 的 Workspace、Project、Work Subject 完全一致；
   Claim/Checkpoint/签名证据不得晚于 Bundle 生成时间。
5. Signature Evidence ID、canonical Ed25519 SPKI DER、Key ID、角色、主体、有效期、
   revoke/compromise 状态全部重新计算或验证。
6. 没有可信签名时间戳时，验证时已经 revoked/compromised 的凭据不能用历史
   `signed_at` 规避当前状态。
7. Checkpoint successor 强制前驱摘要、唯一下一序号、时间不回退和 proof old/new size
   与两份签名 Checkpoint 精确一致。
8. A2 必须覆盖策略要求的全部 role/principal pair，并至少包含两个不同主体；一个主体
   持有多个角色只能达到 A1。
9. Leakage Report 的计数、时间精度、树大小、可链接性下界、关系披露、opening 数量、
   hidden commitment 数量和 mandatory Non-claims 从实际 Bundle 结构重算，不接受编译器
   低报。
10. 恶意大量签名/回执错误不会让报告 schema 因 detail 超限而抛出；detail 有界截断。
11. CLI 以 `O_NOFOLLOW` 打开 regular file，绑定 device/inode/size/mtime/ctime，并按预检
    尺寸有界读取，避免竞态增长把 `readFile()` 变成无上限内存分配。
12. Seal 验证记录、执行输入、Gate Receipt、项目存在性和 Anchor head 原子配对；v10→
    v11 迁移保留既有 lineage event/projection 精确 JSON 与摘要。
13. 完整根门发现 CLI 的旧 PASS 夹具仍由同一主体承担双方签名；保持 verifier 的 A2
    双主体规则不变，改为两把独立测试密钥与两个 principal 共同覆盖策略；随机 Key ID
    必须按 canonical 原始字符串顺序排列，避免夹具偶发不满足 Trust Store schema；两类
    回归都纳入真实构建进程测试。
14. 将 A、N、D、T 和密码学审查拆成正交轴；报告的所有决策字段进入 transcript digest，
    任一 statement、gate、axis 或 check 篡改均被拒绝。
15. 单独提供的 Non-equivocation policy/receipts 进入 verification identity 和持久化
    context；删改 Receipt 不能留下仍自洽的 N2/N3 存储记录。
16. Witness/Public Anchor Producer 不接受调用方自报 root、sequence 或
    `consistency_validated`；它只在验证完整 bundle、operator checkpoint signature 与
    predecessor consistency 后签名推导值。
17. 同 principal 或同 `trust_boundary_id` 的多把 Key 不重复计入 k-of-n；运营方控制边界
    的 Receipt 使验证失败关闭，Monitor 还必须与所用 Witness 控制边界分离。
18. Checkpoint 生命周期拒绝越级，N1 之前不能标为 externally anchored，N2 之前不能
    标为 usable；Verifier 分歧强制 quarantine，不允许多数票/人工覆盖/偏爱官方。
19. Reject Coverage Matrix 以完整 required rule set 代替百分比；向量来源由 schema
    导出 conformance status，regression/fuzz 不能静默成为规范。

这些是同一执行主体的安全自审结果；它们不能替代不同实现、具名密码学专家或独立人员。

## 4. 具名审查必须回答的问题

1. Canonical JSON、safe-integer 限制、uint64 framing 与全部 domain tag 是否排除了跨类型
   重放、歧义编码和第二原像边界混淆？
2. Ed25519 SPKI/Key ID、角色授权、同主体多 Key/多角色、轮换、撤销和 compromise 语义
   是否需要更强的 Credential Registry 或可信时间戳？
3. A0—A4 的降级顺序是否与每种 Claim Profile 的现实主体权限一致；A2 的“不同主体”
   和 A3 的“外部服务独立性”还需要哪些可验证组织属性？
4. 当前 RFC 9162 风格 leaf input（`0x00 || UTF8(sha256:<hex>)`）、inclusion 和 consistency
   实现是否与所声明的实验 Profile 精确一致；是否应改用注册 TransItem/COSE 格式？
5. `anchor_slot_id`、共同创世 Subject、Checkpoint successor、Witness/Monitor 如何组合，
   才能把 `equivocation_detectability` 从 `PARTIAL` 升级，而不产生绝对防分叉误导？
6. 签名 Status Snapshot、Checkpoint 的 `status_head_digest` 与完整状态日志之间应如何绑定；
   在没有 completeness oracle 时，A4 名称和允许说法是否仍过强？
7. Signer Policy 目前由 Bundle 携带、由 compiler signature 绑定，并与 Claim 的 version、
   roles、affected principals 对齐；是否必须再由外部 Policy Registry/Digest 认证？
8. 完整 Bundle 入库、稳定 Key ID、主体 ID、时间、树大小和 proof path 的关联风险是否已
   被 Leakage Report 足够保守地表达；是否需要 Padding/一次性凭据/分层加密？
9. prepare 阶段验证后不保留 Trust Store，只保存其 digest；execute 与 reopen 如何在不把
   Trust Key 写入 SQLite 的前提下增加跨进程复验或独立 verifier attestation？
10. API 的 JSON 对象传输与 CLI 的精确 canonical bytes 验证是否应拆成不同 Profile ID，
    以避免把“对象语义相同”误说成“收到的原始文件字节相同”？
11. A/N/D/T 门是否遗漏可让 A3/A4 external 被错误放行的组合；A4 的 fresh key status
    应采用什么 completeness 与签名模型？
12. k-of-n policy、组织控制边界和 Witness/Monitor 独立性如何由现实注册表证明，而不
    信任自报 `trust_boundary_id`？
13. Oracle 与生产实现是否仍共享了会形成共同缺陷的底层假设；P1—P8 的有限生成域和
    24 个 conformance vectors 需要怎样扩张？
14. decision transcript、差分报告 identity 与 quarantine 是否足以处理两个实现对
    parsing、状态或政策产生不同解释的情况？

## 5. 已知不能批准的内容

- 没有真实交易对手、Credential Registry、WebAuthn ceremony 或法律身份根；
- 没有 COSE/SCITT/RFC 3161 互操作或 conformance suite；
- 没有现实外部 Transparency/Witness/Status/Key Status Service、gossip/monitor 或
  completeness oracle；N2/N3 只用本地生成的控制边界夹具验证算法；
- CLI 与 API 共享同一 verifier 核心，没有跨实现差分验证；
- 本地 Oracle、Corpus、属性和 fuzz 均由同一实现主体维护，只建立 D2；没有 D3/D4/T2；
- 没有性能/压力/长时间/断电/多进程/生产持久卷/跨设备恢复证据；
- 没有具名专家或独立人员审查，`production_security_approval=false`。

## 6. 精确源码清单

下列摘要是本包的机器校验审查边界。根级测试会逐文件重新计算；任一字节改变都必须
更新本包并重新执行完整门禁。

<!-- SOURCE_MANIFEST_BEGIN -->
```text
05fda5ccec29cd19f3e0dbf4538378e9a986927300c98da460f8231016364362  apps/api/package.json
e32753c21e722c0bba5994711b7705a9067adca5cf1cc2f03f45559b7e40188e  apps/api/src/main.ts
d5a8e3a4b21ac6f2b22d2b6033f065f3fde99a5e8d08a8c9b094221872155120  apps/api/src/server.ts
87f360bde79c91d010c179b95e912874d915a9850c417cd107cfdd7e7765c192  apps/api/test/colophon-api.test.ts
7e59016b4d3bbd24938c01b9970f168cd51ca9b6364fb04ef31fcdf1828714b5  apps/api/vitest.config.ts
d1c34bd140d01032b822c8fb512f81c4671dc29678ea5b8a012ea27100896c3c  apps/colophon-verifier/README.md
a2ea91468a87480c882cb338fcc1db6e42e592a45e1eae56cbad0bf98bc0e0ec  apps/colophon-verifier/package.json
be25d24cd3649c8f284724d6aa87e733b91c3a1475d8a2cc2076d11a7edb566e  apps/colophon-verifier/src/cli.ts
80741a808b50b48a458968d45d697d55a1e4aeb112e42127c6dfe0533849cebe  apps/colophon-verifier/test/cli.test.ts
649ee08ccf529f268177b7de6894d8edc5f415281f800bf2c7044d6a36d825a8  apps/colophon-verifier/tsconfig.build.json
9c908d2e353776a60dfa79d594d40bed150a1dc0d228a5280f4fd0c638f5b977  apps/colophon-verifier/tsconfig.json
096b8d1fb438e2b53e00b7cc90f0b5c195c4870983e9a6d2918591ea54f4bb5c  apps/colophon-verifier/vitest.config.ts
35957d19deaa61df50f6cdb5cd2d2cf1430c34a54a549eb4b29c668b7fe80694  apps/web/index.html
a93587fd7b78a1597a44739b3ab136449628f1324edc1a05805e11c676495f66  docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md
e6a0ef5d79c358c3030a71f980a70e516d149a2551283c960c0bd9b80a6c12d7  docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md
d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010  docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md
fe7428f02642715f99c301699b95803a0d640d2a267e247c3aa64a081611da52  docs/COLOPHON_TRACEABILITY.md
7ec5affa7d5f620f632af74f009ab860920aa9077e5a118196bc72df3ca11807  docs/adr/ADR-009-colophon-seal-trust-core.md
f90f9f990177274861e74ea20843e8d536e61945447846b19a413724dd665d3f  docs/adr/ADR-010-colophon-seal-implementation-before-review.md
415a4ffd8df4c51d1ff1b421b4e839538297fc707ca2b95a3326b36d888c9c3d  docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md
e544c0e1030270ea8312ad96396d6e8c545d09f08adf140292f399c27105c9a4  docs/colophon-seal/CLARIFICATION_LOG.md
dd792c5d4b55cbe5859658b6d7b51ecd7000bbcb49472acbb3b61aaeb7e3d58e  docs/colophon-seal/ERRATA.md
b4d91aca2b96153c3396d94be1eba370c74a7941f4903c9f723538fd85c10f14  docs/colophon-seal/PROFILE_HISTORY.md
1153d8ffc9bd5f449c7a320facb68ec77f3624a1366cce9def004ea989e2fbb9  docs/colophon-seal/README.md
994b45aae2b31e9798e878b2fe1a45260fa4851a8db8416f5c46756ebe7b72da  packages/colophon-seal/README.md
8249f20f1855760ddeb1942ca064185f054d26a8c250ba1ebf5b64b304adc866  packages/colophon-seal/conformance/README.md
15a0acd759ade6ec5caa400b2929043429f221ec60e3b64eed3dafae83dd1c4b  packages/colophon-seal/conformance/reject-coverage-matrix.json
ec34401bb96dbad115db28bd99e0ad2c17f6e2aab5a09786937c5e871db78123  packages/colophon-seal/conformance/vector-manifest.json
b0d5941e402c2021714042023fdd9450260e172a85a09dacd84546704edb9db0  packages/colophon-seal/package.json
f2b58df27c498102b7e4111b692115211aeb07b8bae06670b63ad90b3fb175d5  packages/colophon-seal/src/assurance.ts
5c1963d4939727be816403a15afc37623487c1a8e83f69b1a010a09949923afa  packages/colophon-seal/src/bundle.ts
a52e70cd1b94f7a3e9fa196d559de1b0ac0a3f3fa96980f6f9592bafb1d6aa12  packages/colophon-seal/src/claim.ts
3bcc730d7d6e3ab87ee8b651a3074d19002eb485d2577582b9d684decd03acef  packages/colophon-seal/src/conformance.ts
1e00e90663cffbbe639c88c9117d6d3d6150449bd5cc6b3fede84468c7da559c  packages/colophon-seal/src/constants.ts
fabc98f21317733d6c6918ccdea2d238a20d2ae8c86b96e860048a8c7f9e8d00  packages/colophon-seal/src/encoding.ts
696577901a9ad0bde4a36c9a72f8d2a3c59f8f065ca34c34ba6b9a3b3d4f86c9  packages/colophon-seal/src/evidence.ts
39796784d46a19b32307d81dadb26e5263fd7044d33a6886a84cc2814cdb6460  packages/colophon-seal/src/index.ts
b4324f31bc552c093290e223f453da55352d93be37400bd7a77914eae6c2a3a1  packages/colophon-seal/src/merkle.ts
55852cf17c2537ba5b8d4b44705632fe22c5956b85a03d9b57dcd0f0010ceff1  packages/colophon-seal/src/non-equivocation.ts
f12e01996fd05dd13e95fd4d7b8525b17b6162ab098cfa06fc827f1ab391f42d  packages/colophon-seal/src/oracles.ts
cc4e4349f4e30edb9c03d001a204cb3de3a846c57f30e0964fad2840954d4726  packages/colophon-seal/src/policy.ts
535e559d3c753d09a87d4ff828a9326d80fa266780d3538154f71307edb52b8a  packages/colophon-seal/src/record.ts
44bc23aed0f89ec9ce1f9236baad1c61c41070280573e940570d16898eb865b8  packages/colophon-seal/src/schemas.ts
b1705cf8d75df1a538726fc43fb6f1f3b987b78bc950db3a6bdf1650aac6f33a  packages/colophon-seal/src/signatures.ts
6f9cfff9ae083b1c6a265bc8498a773434507b303bbb9ebf34c3c7c0b4378b08  packages/colophon-seal/src/verifier.ts
7d8ed7e86890052178927f73ba1bee12f57081bfcbf279b48bd2a91cd15365ab  packages/colophon-seal/test/assurance.test.ts
1d171a7e2788dd79d9f91273d8442e003e96b1dd06946474fab7e3ff2b1c70bd  packages/colophon-seal/test/bundle-verifier.test.ts
df291c47a05d9c6a3d2477b16c76ed343c49af0f5cd9a33ea35b63a657b68082  packages/colophon-seal/test/conformance-corpus.test.ts
91ff616c201d20e1242649b56bca9be2367c685a6e03db9484d1841ace8a0ea1  packages/colophon-seal/test/encoding-claim.test.ts
25b20dd594694b49157f318cf83203ac061f848f627f1b71d5a1976638f12596  packages/colophon-seal/test/fixture.ts
dd7bef8e96a282870616d7e63f2cfcb32c7558caecefd4f97ea6417ed32a287d  packages/colophon-seal/test/merkle.test.ts
d545d685e2ad461ab3a5bedc7c9fbf47ad3c89505d837a40f11559d48a6787f1  packages/colophon-seal/test/non-equivocation.test.ts
64b31940e2ed1ddea9dd3ff277570f68813114f1b2c50987abdcc7678b5c1eec  packages/colophon-seal/test/oracles-property.test.ts
eff2a6660190b3418d53c628a74af806283b9c47e67d4b2ad72259632de54174  packages/colophon-seal/test/record-integrity.test.ts
9b6251e7c430f189f53ceedfb9e2f7f64d7f8df955cca44592c7cd06e6d96831  packages/colophon-seal/test/signatures-policy.test.ts
49dbab1a8af053aa5fc117550bf310b41db60e41527b12972de5f3c810f0a7cb  packages/colophon-seal/test/structure-fuzz.test.ts
649ee08ccf529f268177b7de6894d8edc5f415281f800bf2c7044d6a36d825a8  packages/colophon-seal/tsconfig.build.json
9c908d2e353776a60dfa79d594d40bed150a1dc0d228a5280f4fd0c638f5b977  packages/colophon-seal/tsconfig.json
590744d52560a9c72fcb1924b528b9e266fad059da58d636dfe718e08e779995  packages/colophon-seal/vitest.config.ts
120e2fc9757a60ac92bc9b73f6af1ca8bc153baf8407d4a5ef411de94d3c2ef1  packages/controller/package.json
be3200547bbf390dd9a35eccd5952c78bf7ae59e27d08b05572c54ec89d3606d  packages/controller/src/capabilities.ts
4b9ce71f9a59ee066997451454fb97137548733f445fe71999768dbc95b097f8  packages/controller/src/colophon-seal-controller.ts
61105664b7aa8af2defaec43b3747154d1580e5672b5cb108cab433b3d26d300  packages/controller/src/proposal-gate.ts
acbc0ced4c703dbb1b00cf9edc8ba52da157fcaf546e416543668f69e37c3746  packages/controller/test/proposal-gate.test.ts
3c62d6fd811792a5676608832a52b4a41c82c15333537ccf085dea350b3584bf  packages/storage-sqlite/package.json
7a3d942c63c218a3e609472c44bfd0e5e8eddc0f19f5cea6252b2c599e4fc161  packages/storage-sqlite/src/schema.ts
bb4201bfb84020b6d050b3e6d113d8b9299273785d0a04ae0254f144d4ed7e79  packages/storage-sqlite/src/store.ts
c9ae9314e6a75fd712352fad28078b3ec8972f589b71114cf3f475be89525d40  packages/storage-sqlite/test/agency-store.test.ts
ea0523eeb1e1223c640e52cd570cb421647f49fbe7f759bd8682eaeb189e4bc7  packages/storage-sqlite/test/colophon-store.test.ts
84feab93024e63f5b889867b5c6b43d5b5320366f7f3cbcbe3b8e6a19cd0a28b  packages/storage-sqlite/vitest.config.ts
51167e8179133166e370523535b716baf868f8423a1468badeb46e3cd027799d  pnpm-lock.yaml
d0faeed752194ba590aaec28e4a22301e2dea97cc2df999e220ae9afb58d67d7  pnpm-workspace.yaml
88a09624b4ac762822893ab7c8a41b2d49941be02b42b2f8829719a06843745a  scripts/check.ts
43f8a94d57c0414a80725d333e749a7752e011dcd6abe13e15eaa00c6727524b  scripts/verify-project-structure.ts
eed9715a7d9e91773b900215c4d30404aac10c51584756bc5499424b50207548  tests/colophon-seal-implementation-review.test.ts
92047a62391e03958979ebb40f89d882f87bef63caa1dae4fc2bb57f6204c31f  tests/colophon-seal-spec.test.ts
240374438c491b57c9934557d6301f62008f79fb3733dad32a0cc640079ba02e  tests/web-accessibility.test.ts
e8ba612a976d63acda589adae2a58bc001588133f4353b2faea0b5dd224ecc6a  tsconfig.base.json
```
<!-- SOURCE_MANIFEST_END -->

## 7. 审查结论模板

具名审查者的交付至少应包含：

```text
reviewer_legal_name:
organization_or_independent_capacity:
reviewed_packet_version:
verified_source_manifest: yes/no
reviewed_spec_sha256:
reviewed_implementation_commit_or_snapshot:
cryptographic_findings:
implementation_findings:
privacy_and_metadata_findings:
interoperability_findings:
required_changes:
decision: reject | approve_experimental_only | approve_with_required_changes | approve_profile
production_security_approval: true/false
signature_or_verifiable_review_receipt:
```

在这份模板被真实具名审查者完成、摘要核验并处理所有 required changes 之前，Continuum
只能声明 `experimental_local_operable`，不得声明独立审查、标准合规或生产安全批准。
