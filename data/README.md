# Continuum Local Data

`data/` 保存 Continuum 的本机运行数据，不是测试夹具或可随意清理的构建产物。

## `live/`

- `continuum.sqlite`：Schema v14 权威事件数据库（2026-08-14 由 v13 显式迁移并验证）；旧 v12 权威对已按原哈希归档，当前库只包含通过正常 Gate 恢复的有效状态和此后产生的审计证据；
- `live-identity.json`：操作使用的非秘密身份记录；
- SQLite 的 `-wal`／`-shm`（若运行时出现）是数据库协调文件，服务运行期间不得复制、
  删除或手工修改。

真实凭据不得写入此目录。Minds API Key 只能存在于 macOS Keychain，由已安装的固定操作 Secret Broker 在本机读取；不得进入环境变量、进程参数、前端、仓库、日志或测试夹具。

备份前停止所有写入并确认没有打开数据库的进程；恢复时使用
`BACKUP_MANIFEST.md` 的准确路径、哈希和步骤。数据库与仓库外 Journal Anchor 必须
成对验证，禁止原地覆盖唯一副本或手工编辑业务表。
