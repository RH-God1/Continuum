# Continuum Minds Protocol

> status: HISTORICAL_LIVE_CONTRACT_VERIFIED; CURRENT_DURABLE_TASK_PATH_LANDED_FIRST_PAID_DELIVERY_LIVE_PATH_PROBED_20260815
> reviewed_at: 2026-08-15
> transport: 第一方 Adapter + 原生固定操作 Secret Broker（ADR-003、ADR-007）

## 1. 权威边界

Minds 是自然语言理解、生成和可观察原生连续性层，不是 Continuum 的权威记忆
数据库。Mind 的措辞、confidence、长期回忆或 tenet 不能直接创建 Active Memory。
Controller 必须验证输出、绑定来源、生成 Continuum ID、经过 Principal Gate，并由
符合条件的人类批准。

2026-08-06 使用的官方资料基线：

- [Documentation](https://build.hellominds.ai/en/docs)
- [Account setup](https://build.hellominds.ai/en/docs/get-started/account-setup)
- [Client library](https://build.hellominds.ai/en/docs/get-started/client-library)
- [CLI](https://build.hellominds.ai/en/docs/get-started/cli)
- [Building skills](https://build.hellominds.ai/en/docs/guides/building-skills)
- [Circles](https://build.hellominds.ai/en/docs/guides/circles)
- [API reference](https://build.hellominds.ai/docs/api)
- [Changelog](https://build.hellominds.ai/en/changelog)

第一方传输固定服务地址 `https://api.build.hellominds.ai`，调用者不能传入任意
上游 URL。依赖树不包含厂商 SDK；实现基于公开线协议事实并由本地合同测试约束。
当前真实入口使用 `BrokerMindsClient`：Node/Agent 只选择编译期 operation，原生
Broker 才从 Keychain 读 Key、构造固定 URL／方法／Header 并发送请求。旧的环境 Key
别名会在 CLI/API 启动时删除，不能作为备用凭据路径。

## 2. Alias 与任务隔离

| task | alias suffix | purpose |
|---|---|---|
| `capture` | `capture` | 从 SourceEvent 提取候选 |
| `conversation` | `conversation` | 仅 Grounded Recall 的有依据回答 |
| `creation` | `creation` | Continue Work Simulation |
| `explanation` | `explanation` | 只解释冲突，不裁决 |
| `followup` | `followup` | 主动跟进草稿与 audited introduce |
| `probe` | `probe` | 原生记忆置换观测 |

Alias 为 `ctm-<workspace-id-sha256前20位>-<task>`，不传原始 Workspace ID。
任务不得共享 Alias；尤其 `conversation` 只允许 Grounded Recall 使用，避免其他
Prompt 破坏审计／回执配对与水位线语义。

## 3. 调用合同

> **2026-08-13 起，本节描述的同步引擎已永久关闭**（`LEGACY_SYNC_EXECUTION_DISABLED`）。
> 它保留在此仅用于解读既有 v1 审计链。生产中的唯一付费路径是第 3.1 节的
> 耐久任务协议；静态门禁 `tests/minds-single-sender.test.ts` 强制生产源码中
> 恰好一个 `sendMessage` 调用点（API 内 Runner）。

### 3.1 耐久 Minds 任务路径（当前生产合同）

```text
POST /minds-tasks/prepare        零权威写入、零任务正文外发、零 Cognition；
                                 返回精确 manifest、payload/presentation 摘要、
                                 短时 confirmation challenge（仅驻 API 内存）
  -> POST /minds-tasks/confirm   服务端重演 Prepare 并逐摘要重验未漂移；
                                 同一事务建立不可变 Preparation + Action
                                 requested/authorized + 原始 action.request
                                 Gate receipt；202 返回 taskId = actionId
  -> Runner claim                恢复优先于新发送；重验 Preparation 完整性、
                                 Mind 绑定、余额下限、nonce 未预存在
  -> 原子 STARTED                Action started + v2 STARTED 审计（含 pre-send
                                 history snapshot）在一个 SQLite/Anchor 事务内
  -> 至多一次 message.send       应用侧 at-most-once、可能为零；任何异常进入
                                 completion_unknown，永不自动重发
  -> GET-only 恢复               nonce 绑定的 history 归属（四页/16MiB 上限）；
                                 unknown -> reconciling -> unknown 循环由耐久
                                 事件驱动，重启后从持久状态继续
  -> 任务专用原子 finalizer      八个 task variant 分别写领域权威 + COMPLETED/
                                 FAILED 审计 + settled Action(+Observation) +
                                 terminal notification outbox，一个事务提交
  -> Task Inbox 投影             从权威记录重建；暂停/继续/再检查一次是
                                 append-only 控制观察
```

关键不变式：`COMPLETION_UNKNOWN` 之后的交互审计只能以 `COMPLETED` 收口——经
reconciliation 发现的确定性无效回复写 COMPLETED 审计（含回复摘要）而 Action
`settled_failed`（违规码在 settlement detail）；`started` 线上的无效回复仍写
FAILED 审计。治理与固定服务授权见
`docs/adr/ADR-012-prepared-minds-task-runtime-authorization.md`，完整设计见
`docs/superpowers/specs/2026-08-12-minds-reliable-task-recovery-design.md`。

#### 发送窗口与重试

确认即开启发送窗口：`sendBy` 由 `confirmedAt + safetyPolicy.maxSendDelayMs`
推出，`maxSendDelayMs` 上限 600 000 ms（即 confirmedAt 起 ≤10 分钟）。Runner
预检不通过时任务停在 `preflight_waiting`，reason code 只有三个：
`PREFLIGHT_UNAVAILABLE`（身份／conversation／history 读不可用）、
`BALANCE_BELOW_FLOOR`（余额低于下限）、`HISTORY_SNAPSHOT_UNUSABLE`（pre-send
history 快照不可用）。重试节奏由 `safetyPolicy.preflightRetryMs`（固定
30 000 ms）驱动，并由 `mindsTaskPreflightRetryDelayMs` 收紧在 `sendBy` 之内
（floor 250 ms）——窗口临近耗尽时不会再等一整拍。窗口耗尽即
`dispatch_expired`（`SEND_WINDOW_EXPIRED`），这是终态：零发送、零消耗、不可
恢复；补救是用**新的 requestId** 重新 prepare/confirm，不是重开旧 Action。
到期终态由存活的 Runner 写入；Runner 只存在于 API 进程内，若进程或其唤醒循环
在窗口内停止运行，`dispatch_expired` 由**下一次 API 启动**的启动扫描补写，
终态时间戳因此可能显著晚于 `sendBy`（2026-08-14 首个真实 canary 晚了约
3 小时，见 `docs/LIMITATIONS.md` 第 156 条）。

#### Broker 错误合同

原生 Broker 对上游 Provider 失败只上报 `errorCode: UPSTREAM_HTTP_<status>`，
响应正文从不跨越 Socket。Adapter 只把状态码语义无歧义的五个规范化为与直连
HTTP 客户端一致的 canonical code：401→`unauthorized`、403→`forbidden`、
404→`not_found`、409→`conflict`、429→`rate_limit`。五个之外的状态码在
Socket 两侧不可进一步区分，如实以 `broker_upstream_http_<n>` 呈现，不做猜测性
归类。该映射缺失时，全新 conversation 的良性 history 404 读不成“已证实不
存在”，会被当成 `PREFLIGHT_UNAVAILABLE`（2026-08-14 首个真实 canary 因此
失去发送资格：Broker 审计只记录了两轮预检，重试循环随后静默终止，
`dispatch_expired` 由下一次 API 启动补写，零发送——完整证据链与验证状态见
`docs/LIMITATIONS.md` 第 156 条；该映射已在 2026-08-15 第二次 canary 中
真实验证，见第 158 条）。

超时分层：invoker 对只读操作保持 35 秒；对 execute 通道（`message.send`／
`conversation.create`）给 150 秒——原生 Broker 在 execute 通道会先等待
所有者在场（Touch ID，上限 120 秒）再发起 20 秒上游调用，单一短超时会把
可带内完成的发送错推入 `COMPLETION_UNKNOWN`→恢复（2026-08-15 首次真实
投递即如此：send 在本地等待放弃后 90 秒于 Broker 侧以 200 完成，恢复循环
按设计取回已验证回复，全程零重复发送，见 `docs/LIMITATIONS.md` 第
158 条）。显式 timeoutMs 选项仍约束所有通道。

### 3.2 旧同步合同（已关闭，仅供解读历史审计）

生成任务必须携带协议版本、任务、严格 JSON Schema、正确示例、私有输入、允许／
禁止 Memory ID，以及精确输出规则。顺序固定为：

```text
本地 Kill Switch / 持久限速
  -> 精确且未过期的隐私出站批准
  -> Prompt 字节上限
  -> Mind ID / enabled / Cognition floor
  -> ensureConversation（caller AbortSignal）
  -> 本地最大 History Fingerprint 水位线
  -> sendMessage（同一 caller AbortSignal）
  -> waitForReply
  -> 必要时 History Recovery
  -> 排除 prompt echo、错误 Mind/Alias、非新鲜项
  -> 提取单一 JSON
  -> Zod、业务 ID 和任务深度验证
  -> Reply Fingerprint
  -> 返回 COMPLETED Audit 交接对象
  -> 调用方用一个 SQLite 事务提交 COMPLETED + 任务结果／回执
```

Adapter 直接持久化 STARTED／FAILED／REJECTED；COMPLETED 必须随已验证结果交给
Controller 原子提交。Capture 的 Quote、UTF-16 Offset、Source ID、重复 Candidate
和禁止 Simulation 校验在 COMPLETED 前完成。

Transport 只对已审计的状态执行有限重试。HTTP 409／502 采用协议规定的有界
重试。连接级异常（fetch 直接拒绝）仅对**幂等 GET** 允许一次 250ms 后的同请求
重试（2026-08-07 观测到平台边缘间歇 `ECONNRESET` 后加入，见 TEST_REPORT）；
POST 的连接级异常一律不重试——远端可能已接收消息，重试会重复发送与重复计费。
409 在远端已接收但响应歧义时可能导致重复发送或计费，当前没有 live 证据支持
静默改变协议，风险见 `docs/LIMITATIONS.md`。

## 4. Grounded Recall

- requestId 派生确定性 `contextNonce`，Mind 必须逐字回显；Adapter 与 Controller
  各自复验一次。
- `assessGroundedAnswerHonesty` 统一执行诚实规则：零引用必须 high uncertainty 并
  记为 `mind_abstention`；存在 unsupported claims 时 uncertainty 不能为 none。
- 单事务权威快照只选择同 Workspace、同 Scope、Active 且通过 Recall Firewall 的
  Memory；禁止和排除集合也进入回执摘要。
- `conversation` COMPLETED 与 `grounded_receipts` 单事务提交；开库时按
  interactionId 双向校验。确定性 `local_abstention` 不产生网络审计并可重算。
- 回执绑定 Workspace、Scope、Question、Context、Answer、Source、Interaction、
  Fingerprint、Journal Head、Selection Policy 和 Exclusion Histogram。
- 同一 requestId 精确重放持久结果；需要新鲜状态时必须使用新 requestId。

共享 `conversation` 线程意味着 Mind 能看见旧轮次。Nonce 能绑定当前请求，不能把
远端历史变成密码学消息队列；`aliasHistoryFingerprintBefore` 仅记录本轮水位位置。

## 5. Audited Introduce（已关闭·历史）

> 2026-08-13 起本节为历史：introduce 已并入第 3.1 节耐久任务路径（task variant
> `followup.operator_message`），旧 CLI `introduce` 子命令固定回答
> `paid_path_moved`。以下保留用于解读既有审计。

历史 live 首次连接证明：常驻 Mind 会合理拒绝未引荐系统。`introduce` 因此不是
普通未记录消息，而是受控的 operator message：

- 使用 `followup` Alias；
- 先持久化 STARTED，再根据结果写 COMPLETED 或 FAILED；
- 受可信服务端时间的持久每日上限约束；
- 要求 `--consent-cognition-spend`；
- caller AbortSignal 贯穿会话建立与发送；
- 本地只能证明介绍消息与审计，不能证明远端 tenet 永久有效。

## 6. Live 入口与凭据边界

`scripts/live-minds.ts` 是完整操作者 Minds 操作面；本地 Web/API 的付费入口是
第 3.1 节的耐久任务协议（`/minds-tasks/prepare` → `/minds-tasks/confirm`），
八个 task variant 全部接受，不再是单一 `explanation` 路径。CLI 当前主要命令：

- `doctor`：只读 Mind、余额、本地库／锚点和悬空审计预检，零 Cognition；
- `task --request-stdin`：唯一付费入口——经回环 API prepare/confirm 一条耐久
  Minds 任务（私有请求只走 stdin 重定向，本终端以 `SEND <摘要末 12 位>` 确认，
  发送只由 API 内 Runner 执行，结果进入 Task Inbox）；
- `binding`：座席绑定登记与查看；
- `settle-unknown`：操作员两步确认的 UNKNOWN 结算，只发只读 GET、零消耗；
- `capture-once`／`recall-once`／`introduce`／`displacement-probe` 与不带
  `--stub` 的 `continue-work`：旧同步付费子命令已关闭，固定回答
  `paid_path_moved` 并给出精确替代 task variant；`continue-work --stub`
  仍为本地零消耗；
- `pending`／`review`／`simulations`／`attention`／`attention-act`／`promote`：
  本地数据库操作；
- `reconcile`：平台只读 usage／credits 与本地账本对照。

本地身份与门禁环境至少包含：

```text
CONTINUUM_MIND_ID
CONTINUUM_DB_PATH
CONTINUUM_JOURNAL_ANCHOR_PATH
CONTINUUM_OPERATOR_USER_ID
```

Key 只存在于 macOS Keychain，并且当前已安装 Broker 必须是该条目的唯一受信
读取应用；它不得进入 API/CLI 环境、Web、Git、日志、回执、测试夹具或聊天。
`CONTINUUM_SECRET_BROKER_SOCKET` 可覆盖默认 Socket，但必须是绝对路径。付费消耗
的同意在耐久两步内完成：prepare 先返回精确出站 manifest 与摘要，confirm 在本
终端以 `SEND <摘要末 12 位>` 绑定该精确内容；旧的 `--consent-cognition-spend`／
`--consent-memory-egress` 标志已随同步子命令一并关闭。悬空 STARTED 永不重发，
只走 GET-only 恢复与操作员 `settle-unknown` 结算。

API 的付费确认走耐久任务两步：`/minds-tasks/prepare` 返回精确 manifest 与全部
摘要（零权威写入、零外发）；`/minds-tasks/confirm` 必须原样回显四个摘要
（`prepareRequestSha256`、`requestSha256`、`payloadSha256`、
`renderedManifestSha256`）加 `authorityHead` 与单次使用的 `confirmationToken`。
服务端重演 prepare、逐摘要重验未漂移后，才在同一事务建立不可变 Preparation +
Action，token 随即失效。Adapter 在持久 STARTED 之后把 interaction、Workspace、task、请求
摘要、出站摘要、固定参数摘要、操作者和不超过十分钟的时窗写入 Broker 授权。
Broker 对 `conversation.create` 和 `message.send` 再次校验；GET 与外部效果不能互借
通道。

错误输出只包含稳定 code、status 和固定补救提示，不打印 error cause、堆栈、Prompt、
回复或账户对象。

## 7. 历史真实平台证据

2026-08-06，在用户明确授权下完成过一次极小范围闭环：

```text
doctor
  -> 首次 capture 因未引荐被合理拒绝
  -> introduce 并由 history 复核送达
  -> capture 成功（Quote/Offset 正确）
  -> 本地人工审批
  -> grounded recall 成功（Nonce、引用、partial、unsupportedClaims）
  -> 同 requestId 重放零 Provider 调用
  -> 重开数据库配对验证
```

该次连接观察到并促成修复：

1. 回复可能以 `<p>`／`<pre>` 和 HTML entity 包装；只剥离传输框架，周围散文仍拒绝。
2. `/histories` 实际最新在前；现以本地最大指纹作水位线，不依赖数组顺序。
3. 回复延迟约 90—200 秒，迟到回复不由后续请求收养。
4. 计费异步入账，余额变化不能精确映射单请求。
5. 持久 Mind 具有连续身份和同意模型，未经引荐会拒绝；这不能被当作无状态函数。
6. 环境 Key 尾随换行会破坏 Header；客户端构造会 trim 且永不回显完整值。

历史证据的范围只是单 Mind、单 Workspace、单记忆、单人操作。它不能证明当前平台
状态、生产规模或本轮修复后的 Broker 路径已经 live 再验证。2026-08-11 的当前修复
已经完成 Broker 固定 GET/POST、短期授权、Adapter/API 接线及离线合同回归，但已安装
Broker 的新签名尚未获得 `MINDS_BUILDER_API_KEY` 当前 Keychain ACL；doctor 在读 Key
前失败关闭。当前生产 API 已对官方公共 Bazaar 完成真实、无凭据的 search／inspect
GET，但没有通过 Broker 访问需凭据的 Builder/Mind 会话，没有发送消息、没有消耗
Cognition，也不能把本地模拟或公共目录读取描述为平台对话。

## 8. 当前本地证据与限制

- Adapter／Transport 合同测试覆盖 Alias 隔离、授权、预算、禁用、401／429、SSE、
  polling、HTML、超时、回声、历史水位线、AbortSignal 和审计映射；精确数量见
  `docs/STATUS.md`。
- Capture／Grounded／Creation 的 COMPLETED 配对由 SQLite 开库校验；Introduce
  使用 audited operator message，但远端计费仍不能加入本地事务。
- Continuum 无法读取、逐条修改或证明删除 Minds 内部原生记忆，只能通过输出探针
  做非权威观测。
- Skills／Apps equip、Circles、附件和其他账户管理面不在当前 Adapter 范围；未经用户
  明确授权不得操作。
- 当前 Broker 版本的真实 capture／recall／continue／introduce／Trust Lens 验证、
  真实 401／429、长 SSE 中断和长期协议漂移均未执行；必须先由所有者在已解锁的
  macOS 原生 Keychain 界面把 ACL 绑定到当前 Broker，再通过只读 doctor 检查余额。
- 已知最近余额记录低于默认 Cognition floor 1；除非实时只读检查证明余额已变化，
  付费消息必须在本地门禁停止。充值、付款、Circle/权限变化不在本任务授权内。

`independent_review: not_performed`
