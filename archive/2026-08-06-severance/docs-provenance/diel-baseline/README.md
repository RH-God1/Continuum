# Diel 来源基线证据

本目录保存两层只读来源证据：

1. 根目录现有文件：`7357954e...` 的整仓可安装比较候选；
2. `module-source-3be8d24/`：用户确认方案 2 后固定的最新逐模块来源身份。

较早候选的文件包括：

- `SOURCE_COMMIT.txt`
- `SOURCE_TREE.txt`
- `SOURCE_ARCHIVE_SHA256.txt`
- `TEST_COMMANDS.txt`
- `TEST_RESULTS.txt`
- `SOURCE_HASHES.json`
- `ENVIRONMENT.txt`
- `BASELINE_RECEIPT.json`

证据文件只记录来源 Commit 和隔离测试；不得让 Continuum 运行时读取 Diel 原仓库。两个来源层都包含已公开的整仓缺口，不能称为 Diel Release 基线。只有 `DIEL_EXTRACTION_AUDIT.md` 批准、字节验证和 Continuum 当前测试同时通过的文件才能进入 Vendor 目录。
