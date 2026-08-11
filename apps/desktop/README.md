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

- 不读取、不接触 Minds Builder API Key；因此双击启动仍能真实运行公开 Bazaar、
  确定性报告、完整本地 Colophon 和 Trust Lens prepare，但 Ask Mind 按钮保持禁用。
  Colophon 的人工 Capsule/谱系路径始终不需要 Key；以受信任服务端环境注入 Key 后
  启动同一个 API main 才会开放两步精确确认的 explanation 路径。ADR-007 已批准并
  单独实现 Codex／Claude Code 的 GET-only Secret Broker，但它没有接入桌面 API、
  没有付费方法，也不构成让本薄壳读取 Keychain 的授权。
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
