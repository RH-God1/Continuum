# Continuum 本地演示

> status: LOCAL_ONLY

## 桌面方式（推荐）

构建过一次（`corepack pnpm check`）并安装 `Continuum.app` 后，直接双击
`~/Desktop/Continuum.app`：启动器读取 `data/live/live-identity.json`，启动
本地 API 并打开浏览器；再次双击提供 打开界面／停止服务／取消。命令行等价：

```bash
corepack pnpm desktop:install
open ~/Desktop/Continuum.app
```

以下为命令行手动方式（与启动器等价的底层步骤）。

## 前置条件

- Node 24+ 与 pnpm；
- 已通过 `pnpm check`；
- 一个绝对 SQLite 路径；
- 一个已经 bootstrap、位于数据库目录之外且同文件系统的绝对 Journal Anchor 路径；
- 操作者 User ID；
- 要运行 Continue Work 时还需真实的 `CONTINUUM_MIND_ID`。API 仍使用 Stub
  Provider，不会访问 Minds 或消耗 Cognition，但拒绝虚构 nil Mind 身份。

Colophon 演示不需要也不会读取 API Key；不要把 Key 放进下列命令。只有另行配置的
Personal Trust Lens Ask Mind 支路可能付费，它不是本节 Colophon 演示的一部分。

## 启动

```bash
pnpm build

CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/continuum-anchor.sqlite \
CONTINUUM_OPERATOR_USER_ID=usr_00000000-0000-4000-8000-000000000001 \
CONTINUUM_WORKSPACE_ID=wsp_00000000-0000-4000-8000-000000000001 \
CONTINUUM_MIND_ID=<configured-platform-mind-id> \
node apps/api/dist/src/main.js
```

成功时只监听 `http://127.0.0.1:8787/`。页面首屏是 Creator Colophon Page，下面
继续保留 Continuity Desk。

## Colophon 无付费验收流

1. 创建 Project，填入创作 brief 和初始 Artifact；在确认 dialog 中检查服务端展示
   摘要后执行。
2. 选择来源 Artifact，填写 recipient Mind ID、独立 Alias、purpose、allowed task、
   minimalContext 与 excludedContext，生成 Capsule preview。此步事件写入 0、Minds
   调用 0。
3. 检查完整 JSON 后，由你显式复制并在外部把它交给目标 Mind。Continuum 不会自动
   发送。只有实际交接后才勾选 attestation 并确认 Disclosure Receipt。
4. 把观察到的 Mind 输出原样粘贴回来；系统记录 `operator_attested` contribution 和
   controller-derived Artifact 边，不伪造 interactionId。
5. 选择版本并由 Creator 批准。可继续演示边界变化（只暂停未来 handoff、旧谱系保留）、
   复核、争议、外部发布观察和零谱系上下文 recall 核对。
6. 在 Timeline/Artifact 卡片检查事件序号、摘要、Alias、派生、人类选择和
   `legal authorship certified: No`。

Receipt 中 Provider retention 固定 `provider_unknown`，propagation 固定 `unknown`，
人工交接的 lease 固定 `not_enforceable_externally`。本演示证明本地控制流和 observed
lineage，不证明真实 Minds、多 Alias 长期记忆或法律作者身份。

> **Colophon Seal 边界：**上述六步仍是 ADR-008 的本地 MVP；它本身不生成
> `.colophon-seal`、Steward WebAuthn 共同签名或外部透明度收据。Proposal Gate 只证明
> 本地控制流，Journal Anchor 只是本地防回滚证据；二者均不是交易对手签名或独立
> 透明度服务收据。页面下方 Seal Laboratory 可以验证一份由外部渠道取得的实验 JSON
> Bundle，并在精确人工确认后只追加导入其摘要，但该结果仍不是独立审查或生产证明。

## Colophon Seal 本地实验验收流

1. 从独立渠道取得纯 JSON `.colophon-seal` 与匹配的公开 Trust Store；不要载入私钥。
2. 在 Seal Laboratory 分别选择两个文件，填写 expected audience、purpose 和一次性
   nonce。浏览器先做大小、UTF-8、safe integer 与精确 canonical JSON 拒绝检查。
3. 点击“只读验证”：本地 API 使用服务端验证时间输出逐属性
   `PASS`/`FAIL`/`PARTIAL`/`STALE`/`NOT_PROVEN`、A0—A4 和 mandatory Non-claims；
   此步权威写入为 0。
4. 只有非 `FAIL` 报告可以准备导入。核对精确展示内容后执行第二次人工确认；Controller
   重验同一 Bundle/Trust Store 与 Project Slice，再原子写入验证摘要、Gate Receipt、
   项目导入事件和 Journal Anchor。完整纯数据 Bundle 会作为审计对象进入 SQLite；
   Trust Store 公钥和任何私钥不会进入，普通列表也不返回 Bundle。
5. 同一 Bundle 也可通过 `apps/colophon-verifier` CLI 离线验证。CLI 与 API 复用同一
   核心，只证明进程分离，不是独立实现或独立密码学审查。

此流程不调用 Minds、不消费 Cognition、不签发证明、不访问外部 Transparency/Status
Service，也不证明法律作者、原创性、贡献者完整性或未观察到的隐藏事件不存在。

Continuity Desk 仍提供：

- 「现在需要你」：待审候选与注意力卡片合流，每张卡说明为什么现在出现、
  涉及哪些记忆与证据、每个按钮做什么（能力、风险、是否需确认、产生哪些
  持久记录），动作后就地显示回执；
- 延续工作（模拟空间）：Stub 草稿与采纳（采纳仍回到待审）；
- 权威记忆（含证据来源）与回执审计轨迹；
- AI 座席与授权：持久 MindsPrincipalBinding、tenet 摘要与永不自动完成清单。

所有 Mutation 要求同一回环 Origin 和 `application/json`，权威写入继续经过
Proposal Gate。服务端状态响应不返回数据库或锚点绝对路径。

## 锚点首次建立

只有已经存在验证恢复点时才允许首次 bootstrap：

```bash
CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/continuum-anchor.sqlite \
pnpm journal-anchor:bootstrap
```

后续启动前可使用 `pnpm journal-anchor:verify` 只读复验。锚点必须在主库目录之外、
但位于同一文件系统；它不是第二设备备份。

## 停止与边界

用 `Ctrl-C` 停止本地 API。不要把端口转发到局域网或互联网；当前没有远程认证、
TLS、反向代理信任、常驻 Worker 或生产部署支持。真实 Minds 操作有两条路径，都不属于本演示：操作员命令行
`scripts/live-minds.ts`，以及网页的耐久任务两步授权（`/minds-tasks/prepare` →
`confirm`，见 `docs/LIMITATIONS.md` 第 148 条）。

## 可验证智能体层（v6）

Desk 的治理面板可以直接声明意图与约束；确认哈希由服务端渲染后下发，页面不自行
计算。真实动作分两步：先「请求」占用 effectKey 并取得授权，再「执行」产生真实
效果并由独立读回复验。未确定的动作提供「按真实状态对账」，已验证成功的动作提供
「撤销并复验」。

```bash
# 只读检查一个已登记备份（不会改变该文件）
CONTINUUM_DB_PATH=/absolute/path/to/backup/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/anchor.sqlite \
corepack pnpm journal-anchor:verify
```

常驻扫描进程（与 API 分开运行；只经门写入，不产生外部效果）：

```bash
CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/anchor.sqlite \
CONTINUUM_WORKSPACE_ID=wsp_... \
CONTINUUM_OPERATOR_USER_ID=usr_... \
CONTINUUM_WORKER_INTERVAL_MS=300000 \
corepack pnpm worker:start
```

关于同时打开同一个数据库：第二个进程**通常会正常打开为 `READ_WRITE`**。
SQLite 的回滚日志模式允许多个连接共存，写入由文件锁串行化，投影全部从 SQL 表
读取而不缓存在进程内，因此 API 与 Worker 并行写入同一数据库时不会互相看不见，
重新打开后完整性校验仍然通过（`scripts/operational-smoke.ts` 第 8 步实测）。
`LOCKED_BY_ANOTHER_PROCESS` 是在真正出现 SQLITE_BUSY 争用时的**回退报告**——
它把「另一个进程正拿着写锁」与「日志被篡改」区分开，而不是一个「拒绝第二个
实例启动」的保证。真正未验证的是跨进程高并发与网络文件系统，见 LIMITATIONS 第 1 条。
