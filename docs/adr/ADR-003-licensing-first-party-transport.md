# ADR-003: 许可门禁关闭 —— Diel 所有者授权与第一方 Minds 传输层

> status: ACCEPTED（所有者裁定 + 委托执行）
> date: 2026-08-06

## 背景

公开提交前有两个许可门禁（LIMITATIONS 旧 4/11）：

1. Diel 仓库根目录没有公开许可证文件，此前的抽取审计只能以"本地受控"为限；
2. 官方 SDK `@animocabrands/minds-client-lib@0.1.3` 的 npm 元数据为
   `UNLICENSED`，作为固定依赖出现在锁文件中，公开仓库会引用（虽不再分发）
   一个权利状态不明的包。

2026-08-06 所有者明确裁定："Diel 由我们自己构建，无需担心公开许可，直接
使用。" 并把 SDK 元数据问题的解决方式委托给执行方自行决定。

## 决定

**Diel**：所有者所有权声明记录在案。Continuum 对 Diel 的代码级审计抽取与
直接使用获得完全授权；`DIEL_EXTRACTION_MANIFEST.md` 的审计纪律保持不变
（它服务于可追溯性，不再是权利瑕疵的补偿）。该授权覆盖本项目；若未来要
公开再分发 Diel 仓库本身，由所有者届时另行决定发布形式。

**SDK**：不采用"保留依赖 + 法律结论备忘"的路线，而是**整体移除**厂商
SDK，替换为第一方 HTTP 传输 `packages/minds-adapter/src/http-client.ts`。
理由：

1. 结构性解决：依赖树中不再有任何 `UNLICENSED` 第三方代码，许可问题
   由构造消失，不依赖对 npm 分发条款的解释；
2. 同时消除一个已知缺陷来源：0.1.3 会把 `/credits` 载荷形状漂移静默强制
   为余额 0（LIMITATIONS 7），第一方实现改为抛出 `credits_protocol_drift`
   类型化错误，"真零"与"漂移"从此可区分；
3. 面缩小：Port 只需要 7 个方法，第一方实现约 500 行且全部可离线合同
   测试；SDK 的 Bazaar/Skills/Circles 等面本就被刻意排除。

实现纪律：线协议事实（Base URL、`X-Api-Key` 头、端点路径、字段名、
409/502 重试节奏、SSE 帧语法、回复判定规则）经对已安装 SDK 的本地审计
提取，属接口事实而非受版权保护的表达；实现为独立编写，未复制厂商源码。
观察到的行为语义（水位线、超时后至少一次 History 检查、`#moca#` 主题
清洗）逐条保留，使真实平台合同证据在传输层替换后仍然成立。

## 后果

- 公开提交的两个许可阻塞项全部关闭；剩余发布前事项均为工程事项。
- `official-client.ts` 删除（经 git 历史与已验证外部基线双重可恢复：
  `git show aeea3d1:packages/minds-adapter/src/official-client.ts`）。
- 传输层行为证据分层：离线合同测试（认证、重试、漂移、SSE、回退）＋
  真实只读 doctor 复验；付费路径的再闭环随下一次授权真实调用完成。
- `zeroBalanceRemediation` 等运维文案随之更新：余额 0 不再有"可能是
  形状漂移"的歧义。
