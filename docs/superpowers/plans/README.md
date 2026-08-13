# Minds Reliable Task Recovery Plans

本目录保存 Continuum Minds 可靠任务恢复的实施计划。计划是待执行说明，不是能力、测试或上线证据。

执行入口：

1. `2026-08-12-minds-reliable-task-recovery-program.md`：总决策、依赖顺序、跨阶段门禁与恢复边界。
2. `2026-08-12-minds-task-foundation-implementation.md`：任务合同、Schema 14、Anchor v5、Preparation 和安全策略。
3. `2026-08-12-minds-recovery-settlement-implementation.md`：至多一次发送、response nonce、API Runner、GET-only 恢复和八个 finalizer。
4. `2026-08-12-minds-consent-api-cli-implementation.md`：exact-scope、逐字节确认、通用 API、CLI 两阶段流程和旁路关闭。
5. `2026-08-12-minds-inbox-web-rollout-implementation.md`：Task Inbox、polling、通知、执行身份、重启 smoke 和 live canary 决策包。

对应规格：`../specs/2026-08-12-minds-reliable-task-recovery-design.md`。

身份地基计划：

- `2026-08-13-continuum-authoritative-root-and-bundle-identity-implementation.md`：先于产品外部效果门禁，按 RED→GREEN 实现唯一 root、Bundle identity、分类与 deterministic projection。该计划已获所有者对方案 1 的明确批准；它不把 unsigned local integrity 描述成签名发布证明。

产品因果闭合计划：

- `2026-08-13-continuum-impact-lineage-closure-implementation.md`：把 simulation citations 与 promotion source/memory 以 exact、atomic、reopen-verifiable edges 接入既有 Repair Engine；不自动修复或批准记忆。

边界：

- 四个子计划按 1 → 2 → 3 → 4 的依赖顺序执行；不得先做 UI 再补权威与恢复语义。
- 本地实现只使用源码、测试、假 Provider 和一次性 DB／Anchor fixture。
- 真实 Minds POST、Cognition、Keychain ACL、live DB／Anchor 迁移、安装、部署和发布始终需要单独授权。
- 每个阶段完成只能证明该阶段当前测试覆盖；没有 live canary 不能宣称真实付费路径已验证。
- production Broker lane 默认 paid cap=0；单次 canary 必须另行授权且 cap=1。24 小时自动恢复结束后，普通 resume 不能重开窗口，只能由一次用户动作触发一个 bounded check-once cycle。
- Inbox 的 task／legacy 历史分别使用 Workspace-filtered keyset pagination；cursor 只是导航令牌，不能描述成授权或防篡改凭据。
- 各文件中的 commit block 只是可选审计检查点；不得把用户既有重叠改动一并 stage，也不得把“计划已写好”提交成“能力已实现”。
