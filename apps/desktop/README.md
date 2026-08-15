# apps/desktop — 桌面启动器边界

> path: `apps/desktop/`
> status: OPERABLE_LOCAL（随 2026-08-07 桌面落地任务引入）

## 目的

把已有的本地产品面（Creator Colophon Page + Continuity Desk，由 `apps/api` +
`apps/web` 组成）包装成可以从 Finder 双击的
`Continuum.app`。启动器是**指向规范仓库的薄壳**，不是仓库副本：复制仓库会
分叉权威 SQLite 对，因此被明确排除。

## 内容

| file | purpose |
|---|---|
| `launcher-template.zsh` | 启动器唯一事实源；`scripts/build-desktop-app.ts` 替换 `__CONTINUUM_PROJECT_ROOT__` 后生成 `Continuum.app/Contents/MacOS/Continuum` |
| `dist/` | 生成的 App Bundle（生成产物，不登记、不备份、不提交） |

## 启动器行为

1. 解析 Node ≥ 24（`~/.local/bin` → Homebrew → `/usr/local` → PATH）；
2. 读取非秘密身份记录 `data/live/live-identity.json`（数据库、Anchor、操作者、
   Workspace、Mind、端口）；
3. 端口上已有 Continuum API（以 `/api/status` 的固定边界声明识别）时提供
   打开界面 / 停止服务 / 取消；
4. 否则启动 `apps/api/dist/src/main.js`（日志
   `~/Library/Logs/Continuum/api.log`），等健康后打开浏览器；
5. `authorityIntegrity` 非 `verified` 时先警告再打开，方便查看只读原因。

## 边界

- 不读取、不接触 Minds Builder API Key；双击启动能真实运行公开 Bazaar、确定性
  报告、完整本地 Colophon 与 Trust Lens prepare。Ask Mind 不再按 Key 配置禁用：
  付费任务经 Web 的耐久 `/minds-tasks/prepare → confirm` 两步发起，可用性在
  prepare 时发现（Mind／操作者／Broker 等前置缺失时以诚实的 503 code 说明）。
  任何路径都不会把 Key 注入 API 进程环境——真实调用只经 ADR-007 的原生
  Secret Broker，而该 Broker 已接入桌面 API：六项固定只读 GET，外加
  `conversation.create`／`message.send` 两项受准入门（短时、精确参数摘要绑定
  票据）约束的 POST。Key 只存在于 Broker 进程内；本薄壳仍无权读取 Keychain，
  Colophon 的人工 Capsule/谱系路径始终不需要 Key。
- 付费尝试上限经启动器携带：`CONTINUUM_MINDS_PAID_ATTEMPT_CAP` 由启动器校验
  （只接受 0–8 的单个整数，非法值失败关闭）后随 `env -i` 白名单进入双击启动
  的 API 进程；启动器同时携带 `HOME`，Broker Socket 由此可解析。未设置时不
  携带，API 按缺省 0（`PAID_MINDS_DISABLED`）付费禁用。
- 拒绝停止端口上不是 Continuum API 入口的进程；不删除任何数据。
- 仓库未构建（`apps/api/dist` 缺失）时失败关闭并给出 `corepack pnpm check`
  修复指引，不在 GUI 语境下自动构建。
- 测试钩子：`CONTINUUM_LAUNCHER_DRY_RUN=1` 打印解析计划且零副作用；
  `CONTINUUM_LAUNCHER_NO_DIALOG=1` 把对话框改为 stderr 输出；
  `CONTINUUM_LAUNCHER_NO_OPEN=1` 打印 URL 而不打开浏览器；
  `CONTINUUM_LAUNCHER_ACTION=open|stop` 在服务已运行时免对话框选择动作。

## 构建与安装

```bash
corepack pnpm desktop:build        # 生成 apps/desktop/dist/Continuum.app
corepack pnpm desktop:install      # 同时复制到 ~/Desktop/Continuum.app
```

安装目标已存在时，只有 Info.plist 携带 `app.continuum.desktop-launcher`
标识的旧 Bundle 会被替换；其他任何内容一律拒绝覆盖。

## 测试

根级 `tests/desktop-launcher.test.ts`：模板无秘密引用与单占位符、Bundle 组装与
plutil/zsh 校验、fixture 仓库上的 dry-run 解析、缺构建失败关闭、非本 Bundle 拒绝
替换、自身重建可替换。
