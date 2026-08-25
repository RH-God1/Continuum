# @continuum/web

单文件静态产品页（`index.html`），由 `@continuum/api` 在 `/` 提供，无构建步骤、
无外部资源。首屏是 Creator Colophon Page，采用 editorial paper/ink/vermilion
视觉，接入真实同源 API：

- 创建 Creator 项目与初始 Artifact；
- 预览只含允许任务、最小上下文和显式排除的 Contribution Capsule；
- 由用户显式复制并在外部完成人工交接，再用精确摘要确认 Disclosure Receipt；
- 记录 `operator_attested` Mind 输出、Artifact 派生、人类审批、边界暂停/复核、
  争议、外部发布观察和零上下文 recall 核对；
- 持续展示 observed-lineage、Provider unknown、非法律作者认证和零自动发送边界。

原有 Continuity Desk 继续渲染注意力台、待审队列、Continue Work（stub）、延续草稿
采纳、权威记忆与门回执，并新增可裁决的修复提案面（接受／驳回都先取服务端展示对象
再二次确认，已处理的提案降级保留可查）。页面同时承载 Minds 任务收件箱：付费
`/minds-tasks/prepare → confirm` 两步授权、逐任务的暂停／恢复／再检查一次，以及
已结算任务的「查看回复」——按 `authorityEffect: none` 如实标注为 Mind 输出，不冒充
记忆。所有权威变化经 API 走同一道主体门；页面动态内容在进入
HTML 模板前转义，确认展示使用 `textContent`。

页面只用于同源 `http://127.0.0.1` 本地产品面，不包含账户认证、Minds Key、远程
部署或 Colophon 付费调用；Minds 付费调用由服务端 Runner 经原生 Broker 发起，页面
只提交授权与确认，不接触任何 Key。不要把它作为静态文件从其他 Origin 打开后跨站调用 API。
当前已做桌面完整流、390×844 响应式、键盘/标签语义与控制台检查；这不等于生产
浏览器矩阵或第三方无障碍认证。

当前页面同时包含 ADR-008 Colophon MVP 和 ADR-010 的 Seal Laboratory。Laboratory
要求 Bundle 与外部 Trust Store 分文件载入，在浏览器端先拒绝 BOM、非法 UTF-8、
unsafe integer、非 canonical JSON、超 1 MiB 文件与已知秘密字段，再由本地 API 执行
只读验证；第三个可选文件提供 Bundle 外固定的 Witness/Anchor/Monitor policy 与
Receipt。页面分别显示 A/N/D/T、审查状态和三个 external gate blocker。只有非 `FAIL`
报告才能进入 prepare，并必须再次精确人工确认后才导入一条
只追加完整纯数据 Bundle、报告及其摘要；页面列表只展示摘要，SQLite 不保存 Trust
Store 公钥或任何私钥。

Seal Laboratory 仍是本地实验产品面：HTML 只是 `presentation_only`，不能把自身当作
独立验证器；没有现实 Steward/WebAuthn 共同签名、外部 Transparency/Witness/Monitor/
Status/Key Status Service、SCITT/COSE 合规、现实身份认证、D4/T2 或生产批准。桌面与
390×844 浏览器检查只证明
当前布局和本机交互，不是第三方安全或无障碍认证。
