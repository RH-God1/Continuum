# ADR-011：Colophon Seal 正交保证程序

> status: accepted
> date: 2026-08-10
> decision_owner: project owner
> implementation_status: local_experimental_implemented
> independent_review: not_performed

## Context

单独使用 A0—A4 会把四种不同问题混在一起：已经披露了什么证据、运营方能否对不同
相信方展示不同历史、实现和向量发现缺陷的能力、以及相信方是否必须相信官方 Verifier。
“第二 Verifier 得出相同结果”也可能只是两个实现共享同一规范错误、代码、依赖或发布
渠道，不能自动成为独立性证明。

## Decision

1. A0—A4 保持原证据轴，不重命名、不追溯改变旧 Bundle；
2. 新增正交 N0—N3、D0—D4、T0—T3 与 `none/design/implementation` 审查轴；
3. A3 external 必须满足 A≥A3、N≥N2、D≥D2 和独立设计审查；
4. A4 external 还必须满足新鲜 supersession/key/anchor 状态、D≥D4、T≥T2 和独立实现审查；
5. cross-organization untrusted use 必须至少满足 T2，并继续受对应证据/非等价门约束；
6. Reject Coverage Matrix 替代负向测试百分比；
7. 只有 normative spec、independent Oracle、adversarial reject 三类向量定义 conformance；
8. Checkpoint 必须经过显式生命周期，N2 前不得成为 `usable`；
9. Witness 必须验证 consistency 后签名完整锚定负载，bare root 和自我橡皮图章不足；
10. Verifier 分歧进入 quarantine，禁止手动覆盖、多数票和偏爱官方实现；
11. v0.1 规范字节冻结，v0.2 通过 supplement、profile history、clarification 和 errata
    处理变化；旧报告不自动升级；
12. 可发布规范、向量、矩阵、Oracle 和离线 CLI，但本 ADR 不授权实际发布或部署。

## Consequences

- 当前源码能够本地计算 N、验证 k-of-n Receipt、执行 D2 门并显示所有生产阻塞；
- 当前官方 CLI 复用核心，因此诚实停留 T0；
- 本地测试、模型自审和同仓库 Oracle 不能把审查状态从 `none` 提升；
- 即使某个 Bundle 达到 A4/N3，本构建仍不会得到 external/production 资格；
- 未来外部审查或独立实现必须绑定精确规范、corpus、源码和构建摘要，不得只给营销结论。

## Alternatives rejected

- 把 A/N/D/T 合成总分：隐藏短板，拒绝；
- 只看两个 Verifier 是否一致：共同缺陷不可见，拒绝；
- 以负向用例百分比作为覆盖率：分母可任意选择，拒绝；
- 所有用途都强制 D4/T2：会把最高保证成本错误施加到本地实验，拒绝；
- 让所有者或实现者批准密码学正确性：违反独立审查边界，拒绝。

## Verification

实现与测试映射见 `COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`、机器可读 conformance
目录、`COLOPHON_TRACEABILITY.md` 和实现审查包。当前外部独立审查仍是
`not_performed`，`production_security_approval=false`。
