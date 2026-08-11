# Colophon Seal Errata

> applies_to: versioned documents only
> current_normative_errata: none

## 处理规则

1. 勘误必须记录受影响文件、版本、精确摘要、错误类型、旧解释、新解释和兼容影响；
2. 纯排版修正仍需新摘要；承重语义修正必须发布新 profile 或 supplement；
3. 勘误不允许重签、覆盖或删除既有 Bundle、Receipt、报告、审查结论或向量；
4. 修复实现后必须增加 regression vector/test，但 regression provenance 不自动定义
   conformance；需要改变规范时另加 normative/adversarial vector；
5. Verifier 分歧产生的问题先 quarantine，待 Errata/新版本和重新验证完成后才能解除；
6. 当前 v0.1 冻结规范没有被就地修改；v0.2 是显式 supplement，不是隐形勘误。

## 登记模板

| erratum_id | affected_version | affected_digest | classification | old_text_or_behavior | corrected_interpretation | compatibility | vectors | review_status |
|---|---|---|---|---|---|---|---|---|

当前没有登记规范性 Erratum。实现级修复记录保存在测试、Git diff 和实现审查包中。
