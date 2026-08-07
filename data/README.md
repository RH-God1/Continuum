# Continuum Local Data

`data/` 保存 Continuum 的本机运行数据，不是测试夹具或可随意清理的构建产物。

## `live/`

- `continuum.sqlite`：Schema v4 权威事件数据库，包含窄范围真实合同证据；
- `live-identity.json`：操作使用的非秘密身份记录；
- SQLite 的 `-wal`／`-shm`（若运行时出现）是数据库协调文件，服务运行期间不得复制、
  删除或手工修改。

真实凭据不得写入此目录。API Key 只允许存在于受信任的服务端秘密机制或环境变量。

备份前停止所有写入并确认没有打开数据库的进程；恢复时使用
`BACKUP_MANIFEST.md` 的准确路径、哈希和步骤。数据库与仓库外 Journal Anchor 必须
成对验证，禁止原地覆盖唯一副本或手工编辑业务表。
