# @continuum/colophon

Colophon 的纯确定性核心：校验 Artifact/Context 哈希、证明 Contribution Capsule 的
私有上下文只能单调收窄、建立项目谱系事件哈希链、重放状态机，并把 Mind 的贡献召回
分类为 `memory_match / partial / conflict / unknown`。

该包是 ADR-008 的 MVP/Airlock 实现，不是 ADR-009 的 Colophon Seal Trust
Core。源码中的 lineage `seal` 表示对本地事件做确定性哈希封装，不表示
Steward 密码签名、外部透明度收据、A1–A4 保证或独立验证器裁决。

该包不访问网络、不读取 Minds Key、不写数据库，也不批准任何内容。持久化由
`@continuum/storage-sqlite` 完成，写入必须经 `@continuum/controller` 的 Proposal
Gate；Minds 输出始终只是被观察的创作内容，不能改写谱系历史。

主要入口：

- `src/lineage.ts`：Airlock 不变量、事件链构造、项目状态机与召回核对。
- `test/lineage.test.ts`：正常流、单调收窄、非法状态转换、哈希篡改和召回分类。

测试：`corepack pnpm --filter @continuum/colophon test`
