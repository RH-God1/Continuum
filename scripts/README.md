# scripts

项目级离线验证和维护脚本。当前入口：

- `check.ts`：顺序执行根级检查和 Kernel、Contracts、Domain、SQLite、Minds Adapter、Controller 六个包的类型、测试、构建门禁；
- `verify-project-structure.ts`：验证冻结地基文件存在；
- `verify-repository-boundary.ts`：验证独立 Git 根、无 Submodule、无符号链接、无仓库外本地依赖、运行时无外部来源引用、无被切断前身名字（ADR-004）；
- `lib/repository-boundary.ts`：可测试的边界审计核心。

后续冻结方案中的独立审计链验证、演示重置和真实 Minds 合同测试脚本只能在对应阶段加入；当前已完成来源基线、字节抽取、根级边界、SQLite 本地权威、Minds 本地合同和 Step 7 Controller 验证。
