# Bazaar Trust Lens

`@continuum/bazaar-trust-lens` 是 Continuum 的只读、确定性“装备前能力尽调”模块。
它读取 Minds Bazaar 的公开 Skill/App 目录，将当前可见的工具元数据转换为候选能力报告；
它不是安全扫描器，不批准 Equip，也不观察装备后的真实行为。

## 为什么现在构建这一版

公开合同与实测共同支持一个窄而真实的产品边界：Bazaar 可以无 Builder API Key
浏览；App detail 当前能返回部分工具元数据；Skill detail 当前可能只返回描述性字段；
列表和 detail 甚至可能给出不同的工具数量。因此 v0.1 保留“不知道”，而不把目录
字段洗成“安全”“官方”或“完整”。

| 能力 | 本轮状态 | 判断 |
|---|---|---|
| Search / Inspect / Normalize / Detect / Report | `BUILD_NOW` | 公开 GET 合同与真实返回足以支撑候选能力尽调 |
| 独立 HTML 报告 | `BUILD_NOW` | 提供实际可查看 UI，同时不碰正在修改的主 Web/API；无脚本、无外部资源 |
| Observable Surface Fingerprint | `FOUNDATION_NOW` | 为可重复比较建立稳定内容身份，不假装存在历史 |
| 两份本地报告的 Capability Delta | `FOUNDATION_NOW` | 能证明“这两次观察不同”，但不能自动发现漂移或缺失历史 |
| Minds 个性化解释 | `INTEGRATED_OUTSIDE_THIS_PACKAGE` | ADR-006 已在 Controller/API 组合层实现选择性上下文、精确 egress、固定 schema、预算门和 SQLite v8 原子收据；本公开包继续保持无 Key、无消息、无 Equip。真实 live explanation 仍待服务端 Key |
| Skill 相似度百分比 | `DEFERRED_WITH_EVIDENCE` | 当前公开 Skill detail 未稳定暴露依赖 App/Tool surface；仅按描述算 87% 会制造精度 |
| 持久化能力图 / 自动漂移告警 | `DEFERRED_WITH_EVIDENCE` | 需要先设计 SQLite 事件权威性、采样计划和缺失响应语义；本轮只提供可复算原语 |
| 自动 Equip / Block / Uninstall | `REJECTED_FOR_V0_1` | 会改变外部状态与信任边界，且附件自身明确列为“现在不要做” |

## 运行路径

先构建：

```sh
corepack pnpm --filter @continuum/bazaar-trust-lens build
```

搜索公开目录：

```sh
node packages/bazaar-trust-lens/dist/src/cli.js search gmail --kind all
```

检查一个 App，并生成机器可读报告：

```sh
node packages/bazaar-trust-lens/dist/src/cli.js inspect app <app-id> --format json
```

生成可直接在浏览器打开的离线 HTML（CLI 本身只写 stdout）：

```sh
node packages/bazaar-trust-lens/dist/src/cli.js inspect app <app-id> --format html > trust-lens-report.html
```

比较两份此前保存的 JSON 报告：

```sh
node packages/bazaar-trust-lens/dist/src/cli.js diff before.json after.json
```

## 数据与控制流

```text
Public Bazaar GET
  -> bounded shape normalization
  -> observed / inferred / unknown evidence ledger
  -> deterministic capability exposure + blast radius + six signals
  -> Candidate Capability Report
       -> text / JSON / self-contained HTML
       -> stable observable-surface fingerprint
       -> explicit local report-to-report delta
```

权威边界：报告是外部公开目录的**候选观察**，不是 Continuum 的权威记忆或批准记录。
模型不参与事实分类；本包不依赖 `@continuum/minds-adapter`，也不读取 API Key。

## 六个能力维度与证据语言

- `READ`：读取、搜索、列出或下载。
- `WRITE`：创建、修改、标注、上传或恢复。
- `DELETE`：删除、移除、清空或永久销毁。
- `COMMUNICATE`：发送、回复、发布、评论或邀请。
- `FINANCIAL`：支付、收费、退款、账单、订阅或资金转移。
- `AUTHORITY`：账户、认证、凭据、角色或权限相关能力。

每项结论必须落在 `observed`、`inferred`、`unknown` 之一。`NONE_OBSERVED`
只表示当前返回的元数据没有匹配到模式，不表示能力不存在。

## 安全与失败边界

- 网络层固定为 `https://api.build.hellominds.ai` 的公开 Bazaar 路由，只实现 GET。
- 请求只发送 `Accept: application/json`，不读取或发送 Builder API Key。
- 搜索、ID、字段、列表、工具数、响应体和本地 diff 文件均有边界。
- 上游错误正文不会进入本地错误；目录字符串去除控制字节，HTML 输出统一转义。
- HTML 不包含脚本、外链字体、图片、追踪器或其他网络资源。
- 列表/detail 工具数量矛盾会保留为 normalization issue。
- 分类器目前使用返回的 HTTP method 与有限英语动作词典；未知/非英语工具名可能不被识别，报告显式记录这一限制。
- `INDETERMINATE`、`NONE_OBSERVED` 与 `NOT OBSERVED` 均是有效结果；禁止提升成安全结论。

## 文件地图

| 路径 | 职责 |
|---|---|
| `src/public-client.ts` | 固定主机、GET-only、无凭据的公开 Bazaar transport |
| `src/normalize.ts` | 不可信目录对象的有界规范化与 list/detail 一致性记录 |
| `src/analyze.ts` | 六维能力、Blast Radius、六类 signal 与证据账本 |
| `src/fingerprint.ts` | 排除时间/热度的稳定可观察表面哈希 |
| `src/diff.ts` | 两份同一候选报告的本地 delta 与防篡改输入校验 |
| `src/report.ts` | text、独立 HTML 与 delta 文本渲染 |
| `src/cli.ts` | `search`、`inspect`、`diff` 实际入口 |
| `test/` | transport、规范化、误报、报告注入、差异和 CLI 回归测试 |

## 验证

```sh
corepack pnpm --filter @continuum/bazaar-trust-lens typecheck
corepack pnpm --filter @continuum/bazaar-trust-lens test
corepack pnpm --filter @continuum/bazaar-trust-lens build
```
