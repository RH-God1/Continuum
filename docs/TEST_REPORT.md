# Continuum Test Report

> status: DESKTOP_SLICE_LANDED_LIVE_RECALL_REVERIFIED
> recorded_at: 2026-08-07（晚间，桌面落地任务）
> environment: macOS 26.3, Node v24.16.0, corepack pnpm 11.9.0（本机无独立 pnpm）
> repository: `main@65517c1` + 本任务工作树（提交见任务收尾）
> task: CONTINUUM-DESKTOP-LANDING-20260807

## 1. 根级门禁

本任务完成态真实执行：

```text
corepack pnpm check
```

结果：退出码 0；正式结构路径 173（新增 6 个正式文件）；根级测试 21 +
包级 23+22+14+34+61+74+10+10 = 248，总计 **269 项全部通过**。机器投影见
`docs/STATUS.md`（由 `pnpm status:generate` 在收尾时重新生成）。

## 2. 本任务发现并修复的缺陷

### D1 — 门禁在纯 corepack 环境下静默死亡（阻塞级）

- 证据：继承树在 18:39 的 STATUS 为 PASS，但本环境 `corepack pnpm check`
  退出 1 且根测试之后无任何输出；`spawnSync('pnpm')` 得到 ENOENT，
  `result.error` 从未被打印；本机（登录 shell 亦然）不存在独立 `pnpm`，
  corepack 不给脚本子进程注入 `pnpm`。
- 根因：嵌套 pnpm 解析依赖全局 PATH 运气 + spawn 错误路径静默。
- 修复：新增 `scripts/lib/nested-pnpm.ts`（解析顺序
  `npm_execpath`(pnpm CLI) → PATH 上的 `corepack` → 裸 `pnpm`）；
  `scripts/check.ts` 逐步打印 `check_step_could_not_run` / `check_step_failed`；
  `scripts/generate-status.ts` 在门禁无法运行时拒绝生成投影；根 scripts 的
  `build`/`test`/`typecheck` 改用 `corepack pnpm -r`。
- 回归：`tests/nested-pnpm.test.ts` 6 项（JS CLI 重入、原生二进制、非 pnpm
  execpath 忽略、悬空 execpath 回退、裸回退、非可执行 corepack 拒绝）。

### D2 — `/api/status` 泄露 Journal Anchor 绝对路径（文档承诺违背）

- 证据：真实启动后 `curl /api/status` 含
  `journalAnchorPath: /Users/…`；ARCHITECTURE §6 与 README 承诺状态响应不含
  数据库／锚点绝对路径；旧实现只剥离了 `databasePath`。
- 修复：`apps/api/src/server.ts` 同时剥离 `journalAnchorPath`；
  `apps/api/test/api.test.ts` 断言两个键都不存在（键缺失，而非仅值为空）。
- 复验：修复后真实重启，`grep journalAnchorPath|databasePath` 命中 0。

### 评审修正（自审查发现，均已回归）

- `apps/api/src/main.ts` 优雅停机：改为守卫标志 + `process.on`，第二个信号
  强制退出，避免重复 handler 竞争；停机走 `api.stop()` 释放 SQLite 对，
  超时 10 秒兜底退出（回滚日志保证安全）。
- `apps/api/src/server.ts` `stop()` 增加 `closeIdleConnections()`，浏览器
  keep-alive 空闲连接不再无限期挂住关闭。
- `scripts/build-desktop-app.ts` 用 split/join 替换 `String.replace`，
  防止路径中 `$&` 型序列被当作替换模式。
- 启动器等待循环检测子进程死亡（`kill -0`），启动即死时立即失败并指向日志，
  不再空等 20 秒。
- 模板头注释不得包含占位符字面量（构建器强制恰好一次占位符——该约束本身
  在首轮根测试中真实失败过一次并修正，未隐藏）。

## 3. 桌面启动器与真实端到端

新增 `apps/desktop/launcher-template.zsh` + `scripts/build-desktop-app.ts`；
`corepack pnpm desktop:install` 组装并安装 `/Users/r/Desktop/Continuum.app`
（薄壳指向规范仓库；复制仓库会分叉权威 SQLite 对，被明确排除）。

真实（非 fixture）验证序列，全部退出码 0：

1. 安装 Bundle 干跑：解析出真实身份（DB、Anchor、operator、workspace、
   mind、端口 8787）、`plannedAction=start_then_open`；
2. 无浏览器真实启动：`would_open` + `integrityVerified=1`；
3. 运行面探测：`/api/status` `READ_WRITE`、双 integrity verified、
   eventCount 8、issueCount 0，且不含数据库／锚点路径（D2 修复后）；
4. 活跃边界探测：伪 Host → 421；跨源 mutation → 403；`text/plain`
   mutation → 415（与离线负向测试一致的真实行为）；
5. 已运行分支 `ACTION=open` → `would_open`；
6. `ACTION=stop` → SIGTERM 优雅停机（日志含 `stopping`），端口释放；
7. 停机后 `journal-anchor:verify`：两项 integrity verified、8 事件、0 问题；
8. 评审修正后重装 Bundle（`replacedInstalled=true`，仅替换自有标识的旧
   Bundle）并重复启动→探测→停机循环，全部通过。

根级 `tests/desktop-launcher.test.ts` 6 项覆盖：模板无秘密引用/单占位符、
Bundle 组装与 `zsh -n`/`plutil -lint`、fixture 仓库 dry-run 解析、缺构建
失败关闭、非本 Bundle 拒绝替换、自身重建可替换。

## 4. 真实 Minds 序列（本任务的授权范围内）

凭据只经 `$HOME/.local/bin/with-minds-keychain` 注入子进程环境；密钥值未
进入仓库、日志、聊天或本报告。身份：`data/live/live-identity.json`。

### 4.1 doctor（零费用，GET-only）

- 首两次运行失败：`network_error`，追踪定位为对
  `…/v1/humans/…/minds` 的首个 fetch 即 `ECONNRESET`（携带降敏追踪器复现）；
  同一时段 curl 与裸 fetch 对同一主机成功，独立复现脚本亦成功——判定为
  平台边缘间歇性连接重置，非本仓库栈缺陷；
- 处置：Transport 为**幂等 GET** 增加单次有界连接级重试（250ms），POST 明确
  排除（重置后重试可能重复发送与重复计费）；新增 3 项协议回归（GET 重试一次
  后成功、POST 连接失败零重试、abort 不重试），原 transport 拒绝测试相应
  收紧为两次拒绝并断言请求数；
- 复验：doctor 退出码 0——listMinds/getMind/双余额 GET 全部 HTTP 200，
  配置 Mind 在清单中、启用、余额高于下限且探测前后不变。
  预检：无悬空 STARTED，24h 窗口已完成 1 次（前夜 `creation`），8 次/日
  上限内剩余 7。

### 4.2 单次窄范围付费回归（`recall-once`，经明确同意）

授权依据：所有者在本任务对话中按 doctor→consent 顺序明确批准。

- 第一步（仅 `--consent-cognition-spend`）：打印精确出站清单——单条记忆
  `mem_8c2fab56-cbf7-42df-8c3d-4f121288d95e`（2026-08-06 人工批准的决定）、
  workspace 绑定、619 UTF-8 字节、payload SHA-256 与 context nonce——随后
  `consent_required` 退出码 3，未发送、零消耗（同意门真实拒绝路径验证）；
- 第二步（双同意）：清单以当轮 payload SHA-256
  `22191549425e83f5aa882c53fb6922a85bb1f9a20a7248995c626d5934f0455c` 绑定
  批准；Mind 经修复后的发送路径真实作答：`disposition=answered`、
  `answerOrigin=mind`、引用恰好该记忆、`uncertainty=partial` 且明确列出
  记忆未覆盖的部分（诚实字段生效）；回执
  `gcr_ca98f259-860a-490a-8545-3a7c3b0be0d9`；Cognition
  10.30796985 → 7.41029777（本次约 2.8977）；退出码 0；
- `introduce` 未重发：Mind 按既有 tenet 返回合规 JSON，符合"仅在新 Alias
  或授权失效时才付费重发"的规则。

### 4.3 落库配对与完整性读回（成功码不当回执）

- `mind_audit_events` 新增 `conversation` STARTED(13)/COMPLETED(14) 对，
  interaction `min_ea7f8d8c…`；
- `grounded_receipts` 新回执携带同一 interaction id 与 workspace；历史与
  本次共 2 个 conversation COMPLETED 全部配对（2/2）；
- `journal-anchor:verify`：`authorityIntegrity=verified`、
  `journalTailAnchor=verified`、memory events 仍为 8（本操作不产生权威
  记忆事件）、0 问题；
- `reconcile`（只读 GET）：窗口内本地完成 2（creation+conversation）、
  失败 0、**悬空 STARTED 0**、余额观察 7.41029477；平台 usage 端点仍
  `API_ERROR`（既有限制），报告如实拒绝逐调用归因；
- 收尾 doctor 再次退出码 0。

平台侧注记：两次相邻余额读数间存在 ~0.0000x 级微小漂移（平台异步计费），
与本地完成账本一致性判断不受影响。

## 5. 恢复点

- 变更前基线：`CONTINUUM-BASELINE-20260807-195549-7fb07f2d`
  （972 文件、3,399,056 字节 + 匹配 Anchor；逐文件 SHA-256、双
  `quick_check=ok`、成对重开两项 verified；准确路径见 `BACKUP_MANIFEST.md`）；
- 完成态恢复点：见 `BACKUP_MANIFEST.md` 本任务完成行（快照在文档定稿后
  创建并验证）。

## 6. 尚未验证（如实保留）

- capture／continue-work／displacement-probe／introduce 的付费路径本轮未
  重发（授权范围为单次窄范围 recall）；其修复后行为仍只有离线合同证据；
- 平台边缘连接重置的根因在平台侧，无法本地修复；GET 重试将单次重置化解，
  连续重置仍会如实失败（reconcile 首次尝试即如此，重试后成功）；
- 平台 usage 端点持续 `API_ERROR`；逐请求精确计费归因不可用；
- 生产部署、远程认证、常驻 Worker、多进程写入、断电矩阵、全新空 Store
  离线安装、不同模型或第三方独立审查；
- `Continuum.app` 未签名、未公证：本机 Finder 直接可用；经隔离属性传播
  （如 AirDrop）到其他机器会被 Gatekeeper 拦截——按单机产品边界如实披露。

`independent_review: not_performed`

---

# 附：CONTINUUM-CONTINUITY-DESK-20260807（同日第二轮）

> status: CONTINUITY_DESK_LANDED

## A. 门禁

收尾 `corepack pnpm check`：退出码 0；正式结构路径 174；根 21 + 包
23+26+14+38+61+76+10+12 = 260，总计 **281 项全部通过**（本轮新增 12：合同
绑定正负例 4、存储绑定/篡改/迁移 4、清单声明 2、API 目录与绑定路由 2，另有
既有用例内的证据断言收紧）。本段数字来自真实运行输出；初稿曾写入一个未运行
的预测计数，随即以实际输出订正——错误本身按诚实原则留此说明。机器投影见
`docs/STATUS.md`。

## B. 本轮建设

- **Schema v5（纯追加）**：`minds_principal_bindings` 表 + 触发器 + 开库
  digest/supersession 链校验；先在真实 live 数据库的隔离副本上完整演练
  v4→v5 迁移与写入/重开（副本 user_version 5、quick_check ok、计数不变），
  再在真实库执行；live 座席绑定 `mpb_826eccf6…` v1 已登记
  （operator_attested，tenet SHA-256 `bf0a8510…`，允许出站
  capture/conversation/creation/probe）；`journal-anchor:verify` 通过。
- **能力清单补齐**：输入/输出合同、前置状态、预期持久记录、幂等、失败恢复
  + `deriveCapabilityRiskLevel`（由效果域/可逆性/批准者推导，杜绝 riskHint
  洗白）+ `GET /api/capabilities`；文档生成器同步。
- **Continuity Desk**：`apps/web/index.html` 重写为事件/意图驱动工作台；
  待审与注意力合流为「现在需要你」，每张卡带触发原因（规则@版本）、涉及
  记忆/证据（`evidenceSourceIds` 已进入 pending/memories 响应）、按钮自述
  （能力/风险/确认/预期记录）与就地回执；新增 AI 座席授权面板与边界页脚。
- **修复一处编辑事故**：一个 NUL 字节混入 store.ts 模板字面量（写入时立即
  发现并以 `|` 分隔符替换；grep 二进制征兆即证据），未进入任何提交。

## C. 真实验证

- 桌面 App 启动 → `/`（新 Desk HTML）、`/api/capabilities`（9 能力）、
  `/binding`（真实 mpb 记录）全部就绪；浏览器实测渲染与文案（截图 + 全文
  提取覆盖五个分区，含 live simulation_ready 卡与全部按钮说明）；
  launcher `ACTION=stop` 优雅停机，端口释放。
- 追加式历史按原样显示：切断前模拟记录的旧主体显示名密封于 digest 链内
  （LIMITATIONS 24）。
- 零 Cognition 消耗：本轮唯一 live 写入是本地绑定记录；无网络发送。

## D. 尚未验证（承继并新增）

- 受控反馈回传 Alias 与 `followup` 解释生成：付费，授权门后未建；
- audited introduce 版本的绑定升级：待下一次真正需要的 introduce；
- 其余承继 §6（前轮）与 LIMITATIONS 全表。

`independent_review: not_performed`
