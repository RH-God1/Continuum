# Project map projections

此目录保存从仓库真实状态机械生成、可由根门禁逐字节复验的项目地图。

- `file-registry.json`：`FILE_REGISTRY.md` 的逐文件机器可读伴随表，覆盖 Git
  已跟踪文件与未被忽略的正式工作树文件；运行
  `node scripts/generate-file-registry.ts` 生成，使用 `--check` 只读复验。
- 人类应先阅读根目录 `FILE_REGISTRY.md` 与 `PROJECT_STRUCTURE.md`；本目录不替代
  它们的架构解释，只负责关闭逐路径遗漏。

生成文件不得手工编辑。新增、移动或归档正式文件后必须重新生成并运行根门禁。
