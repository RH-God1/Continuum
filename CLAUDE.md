# Continuum 开发入口

开始任何工作前必须完整读取：

1. `/Users/r/.codex/AGENTS.md`；
2. 本仓库 `AGENTS.md`；
3. `README.md`；
4. `PROJECT_STRUCTURE.md`；
5. `docs/ARCHITECTURE.md`；
6. `docs/INVARIANTS.md`；
7. 当前阶段相关文档。

Continuum 不在 Diel 仓库中开发，也不在运行时依赖 Diel。Diel 只作为只读来源；任何抽取都必须先经过代码级审计并登记来源、哈希、测试与适配差异。

当前总入口为：

```bash
pnpm check
```

该命令的通过只证明其当前覆盖范围，不能证明尚未实现的产品阶段已经完成。

