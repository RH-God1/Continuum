# ADR-007 — Codex / Claude Code 不可见密钥通道

> status: accepted_implemented_current_host_acl_reauthorization_required
> date: 2026-08-08; revised 2026-08-11
> scope: `macOS Keychain → native broker → Unix socket → MCP → Codex / Claude Code`

## 用户决定与目标

所有者要求 Codex 与 Claude Code 根据当前项目所需的环境名，自主使用
已存入 macOS Keychain 的 API Key 完成 API 调用；两个 Agent、MCP、Shell
子进程、日志和聊天均不能取得 Key 值。该决定授权本机通道；外部效果只能在
Continuum 已持久化 STARTED、通过独立操作者与座席准入、预算门、精确出站批准和
当轮用户确认后获得短期票据。它不自动授权 Equip、账户权限、付款、充值、Circle
变化、任意发送、任意记忆出站或部署。

## 决策

不再把 Key 导出为环境变量，也不让 Codex／Claude Code 直接执行
`security find-generic-password -w`。新增一个独立编译、hardened-runtime ad-hoc 签名
的 macOS 原生 Broker：只有它能从 Keychain 读取规范服务项、加入认证并
完成网络调用。Agent 只看到状态与只读调用；受准入约束的外部效果只由 Continuum
耐久 Runner 直接调用 native lane；provider、
origin、认证方式、operation、effect 和参数规则都编译在 Broker 中。

```text
macOS Keychain（service = 项目环境名，account = 当前 macOS 用户）
  → trusted application ACL：只信任已安装 Broker
  → ContinuumSecretBroker（编译期 provider/operation 注册表）
  → 0700 runtime dir + 0600 Unix socket
  → 无密钥 TypeScript client
     ├─ keychain_api_status（Codex／Claude Code stdio MCP）
     ├─ keychain_api_call（只读；Codex／Claude Code stdio MCP）
     └─ channel.execute（非 MCP；仅 Continuum 耐久 Runner）
```

当前唯一具体 provider 是 `minds`。只读通道注册
`list|get|balance|usage|history|conversation.get`；外部效果通道只注册
`conversation.create`（state-changing）与 `message.send`（metered）。每个外部效果
授权精确绑定 interaction、Workspace、task、请求 SHA-256、出站载荷 SHA-256、固定
参数 SHA-256、操作者及不超过十分钟的批准时间窗。这些字段是精确绑定，
不是调用方可自行签发的密码学凭证；因此每个 `channel.execute` 还必须在原生
Broker 内通过 macOS Device Owner Authentication（设备所有者认证），系统提示绑定
Action 与请求指纹。请求不能指定 URL、Host、Header、HTTP 方法、任意路径或
Keychain 服务名。Broker 先解析 provider/operation、校验 lane、参数与绑定对象、
完成所有者认证，再读 Key；未知或恶意路由以及未确认效果在 Keychain 访问前拒绝。
成功响应离开 Broker
前降敏值和字段名，MCP 再执行一层不知道真实 Key 的降敏。

## OS 与进程边界

- 安装根、bin、client、run、log 均为所有者 `0700`；Broker 与 ACL 工具 `0500`，
  client JavaScript `0400`，LaunchAgent `0600`，Socket `0600`。
- Keychain ACL 必须**替换所有** decrypt／derive／export-clear／export-wrapped／MAC／
  sign ACL 的 trusted application；只新增一条 Broker ACL 而保留 `/usr/bin/security`
  属失败状态，服务不得启动。
- 每个 provider 的 origin/auth/path/operation/body 映射固定在签名 Broker 中；使用
  ephemeral URLSession、禁用 cookie/cache/proxy、拒绝 redirect；请求
  32 KiB、响应 1 MiB、30 次/分钟、4 并发。
- 审计日志只记录 operation、outcome、HTTP status、时间和 `keyExposed=false`，不记录
  参数、URL query、请求／响应正文、错误 cause 或凭据。
- Broker 更新会改变 designated requirement 时，必须先构建和验证新二进制，再由
  所有者通过原生 Keychain 授权把 ACL 切换到新签名；禁止覆盖后假设旧 ACL 仍有效。

## 宿主配置与旧代码处置

Codex 与 Claude Code 的 user-scoped MCP 同名为 `continuum_keychain_api`，只保存
Node、MCP 文件和 Socket 路径，不保存 Key、Keychain 服务名或认证 Header。
Claude 的无提示权限仍只允许状态和只读两个精确工具名，不允许整个 server、
`keychain_api_execute` 或任何其他 MCP；外部效果由 Continuum 运行路径直接通过同一
Socket 和票据调用，不依赖 Agent 的宽泛工具授权。
原有 `protocol/broker-client/tooling` 重复模块已由 `channel.ts` 取代，MCP 由
`mcp-server.ts` 承担。Shell 兼容需求由单一 `cli.ts` 显式承担：它复用同一 channel，
只映射已编译的只读 operation，不恢复把 Key 注入任意子进程的旧行为。安装面保留
`channel.js`、`cli.js`、`mcp-server.js` 三份从源码构建的客户端。

## 历史与当前验证证据

- 2026-08-09 历史版本：Codex/Claude user-scoped MCP connected，Keychain secret-read
  ACL 只信任当时已安装 Broker，连续读取无弹窗，`minds.get` 实调 HTTP 200，launchd
  崩溃恢复后通过当时安全门。该证据不自动覆盖后来重签名的二进制。
- 2026-08-13 当前源码：8 个 native operation、读／外部效果双 lane、MCP 仅暴露两项
  只读工具、固定 POST body、
  精确票据字段、参数篡改、Unicode 跨运行时参数摘要、降敏和 Key 预检的原生自测通过；
  `keyValuesRead=0`、`networkCalls=0`。TypeScript/MCP 合同测试覆盖两个只读工具和不可用
  任意进程入口。
- 当前已安装 Broker 能启动并提供 Socket，但安全验证器报告
  `KEYCHAIN_READ_ACL_MISSING:MINDS_BUILDER_API_KEY`；只读 doctor 以
  `CREDENTIAL_UNAVAILABLE` 失败关闭、`keyExposed=false`。Mac 当前锁定，不能代表
  所有者完成原生 ACL 授权。因此当前版本**没有**真实 Minds 网络复验，不能沿用
  2026-08-09 的 live-verified 状态。

## 不能过度声称

这是“智能体进程不可获得 Key 值”且“同 UID 调用方不能静默产生外部效果”的实用隔离，
不是抵抗 root、内核、调试器、UI 控制攻击，或已经获得本机交互授权的恶意程序的硬件安全模块。
安全主张是“需要一次 OS 设备所有者决定”，不是“能证明人类读过完整正文”。旧 Keychain ACL API 已被
Apple 标记 deprecated；使用它是因为现代 generic-password API 不提供按 trusted
application 原位编辑的等价接口，系统升级后必须重测。

Swift 在把认证头交给 URLSession 时不可避免地短暂构造 `Data`／`String`；原始
Keychain 缓冲区会在 `defer` 中用 `memset_s` 清零，但不能证明 Foundation 的全部内部
副本即时清零。安全主张是 Key 不跨越 Broker 进程边界，不是“进程内从未出现 Key”。

MCP 的 read-only annotation 是工具提示，不是唯一安全控制；真正的控制
位于 Broker 代码内的操作 allowlist、双 lane、短期票据、固定 transport 和 Keychain
ACL。本轮没有不同模型、
第三方人员或渗透团队审查：`independent_review: not_performed`。

## 恢复与回滚

本次多 provider 重构前恢复点为
`CONTINUUM-SECRET-CHANNEL-BASELINE-20260809-002351-00627311`，准确路径、文件数、
哈希、数据库／Anchor 成对验证与宿主配置副本登记在 `BACKUP_MANIFEST.md`。备份不含
任何 Key 值。回滚必须先停止 LaunchAgent，保留当前失败版本，再恢复宿主配置；Keychain
ACL 只能由所有者通过原生授权明确改回指定可信应用，不能从备份复制秘密或静默放宽。
