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

不要把 API Key 放进下列命令；API 没有付费调用能力，也不读取该密钥。

## 启动

```bash
pnpm build

CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/continuum-anchor.sqlite \
CONTINUUM_OPERATOR_USER_ID=usr_00000000-0000-4000-8000-000000000001 \
CONTINUUM_WORKSPACE_ID=ws_00000000-0000-4000-8000-000000000001 \
CONTINUUM_MIND_ID=<configured-platform-mind-id> \
node apps/api/dist/src/main.js
```

成功时只监听 `http://127.0.0.1:8787/`。页面是 Continuity Desk：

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
TLS、反向代理信任、常驻 Worker 或生产部署支持。真实 Minds 操作只允许通过
`scripts/live-minds.ts` 的显式同意门禁执行，不属于本演示。
