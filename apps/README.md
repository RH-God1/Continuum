# apps

Continuum 的可运行应用入口集合。应用只能依赖本仓库 `packages/*` 或明确批准的外部包，
不得读取任何外部仓库（ADR-004）。API、Web、桌面薄壳与常驻 Worker 均已有真实进程
入口；`secret-broker` 是 ADR-007 的独立 macOS Keychain 边界，给 Codex／Claude
Code 提供编译期 provider/operation 调用，不接入桌面 API 的付费路径。

| path | purpose | secret / external effect boundary |
|---|---|---|
| `api/` | loopback HTTP API、Colophon 控制面与 Web 静态服务 | Colophon 零 Minds/零发布；SQLite 写入经门；唯一 explanation 路径需独立配置与确认 |
| `web/` | Creator Colophon Page + Seal Laboratory + Continuity Desk | 不直接读取 Key、数据库或 Keychain；Seal 只读验证需 Bundle/Trust Store，可选 Witness/Anchor input，Capsule 只由用户显式复制 |
| `desktop/` | Finder 可启动薄壳 | 不读取 Keychain；启动本地 API 并打开浏览器 |
| `worker/` | 确定性常驻扫描进程 | 无网络、不读 Key，只经门发射注意力事件 |
| `colophon-verifier/` | 实验 Seal v0.2 离线 CLI | 无网络/私钥；三类输入分文件；复用同一核心/T0，非独立实现/审查 |
| `secret-broker/` | 签名原生 Broker + 无 Key MCP | Key 只在 Broker 内；当前只有固定 Minds GET，无付费／消息／Equip |
