# Archive manifest

| field | value |
|---|---|
| archive_id | `CONTINUUM-LIVE-V12-RETIREMENT-20260811-0960e0e6` |
| task_id | `CONTINUUM-MINDS-FULL-LANDING-20260811` |
| archived_at | `2026-08-11T18:53:33+08:00` |
| reason | Preserve the former live v12 authority pair unchanged, remove frozen severed-predecessor history from the active formal tree, and initialize a clean v13 authority pair. |
| source_database | `/Users/r/Documents/ChatGPT/香港黑马/data/live/continuum.sqlite` |
| archived_database | `/Users/r/Documents/ChatGPT/香港黑马/archive/2026-08-11-live-v12-retirement/data/live/continuum.sqlite` |
| database_size | `573440` bytes |
| database_sha256 | `0960e0e643a17143ae9f791f4d842149377294c484258b50bfc883ef54043842` |
| database_user_version | `12` |
| source_anchor | `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite` |
| archived_anchor | `/Users/r/Backups/Continuum/journal-anchors/archive/2026-08-11-live-v12-retirement/continuum-live-anchor.sqlite` |
| anchor_size | `20480` bytes |
| anchor_sha256 | `bb68465950650157752f7ebce794f361e6daa0ad54ce923ea183b848c2c37c5e` |
| move_verification | `VERIFIED`: both post-move hashes equal their pre-move hashes; both SQLite `integrity_check` results are `ok`; the former active paths were vacated. |
| runtime_status | `ARCHIVED_READ_ONLY_NOT_RUNTIME_INPUT` |
| retention_status | `RETAIN`; Codex must not delete this pair. |

The database and Anchor form one recovery unit. Never restore, migrate, or inspect one as if it independently proves authority integrity.
