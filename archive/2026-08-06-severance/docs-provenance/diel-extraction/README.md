# Diel Extraction Evidence

本目录保存机器可读的逐文件字节抽取映射。`extracted-files.v1.json` 只登记
保持原字节的 Vendor 文件；所属模块仍可在总 Manifest 中分类为
`EXTRACT_WITH_ADAPTER`。`scripts/verify-diel-extraction.ts` 将它与本仓库
冻结的 Diel 来源哈希清单对比，并拒绝字节漂移、路径逃逸、重复映射或未登记的
Vendor 文件。

此目录不包含 Diel 运行时路径、凭据、用户数据或可执行产品状态。
