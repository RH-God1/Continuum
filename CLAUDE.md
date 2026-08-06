# Continuum 开发入口

开始任何工作前必须完整读取：

1. `/Users/r/.codex/AGENTS.md`；
2. 本仓库 `AGENTS.md`；
3. `README.md`；
4. `PROJECT_STRUCTURE.md`；
5. `docs/ARCHITECTURE.md`；
6. `docs/INVARIANTS.md`；
7. 当前阶段相关文档。

Continuum 与任何前身项目零关系（ADR-004 全面切断）：不存在来源仓库、抽取通道或对照上游；`packages/memory-kernel` 是第一方代码。`verify:boundary` 以 `no_severed_predecessor_name` 不变量强制运行时代码、配置、脚本与测试不出现被切断前身的名字。

当前总入口为：

```bash
pnpm check
```

该命令的通过只证明其当前覆盖范围，不能证明尚未实现的产品阶段已经完成。

