# 归档：旧同步付费路径（2026-08-13）

> archive_id: `LEGACY-SYNC-PAID-20260813`
> task_id: `CONTINUUM-TRUE-LANDING-20260813`
> rule: 归档而非删除；本目录内容不参与任何验证、构建或运行时；仅供所有者查阅。

## 内容

| 原路径 | 归档路径 | 替代能力 |
|---|---|---|
| `apps/api/src/live-trust-lens.ts` | `apps/api/src/live-trust-lens.ts`（本目录内） | `explanation.personal_trust_lens` Minds Task（`/minds-tasks/prepare` → `/minds-tasks/confirm` → API 内 Runner 单次发送） |

## 归档原因

该文件构造旧的同步 Personal Trust Lens 付费 Provider：在一次 HTTP 请求内
mint `createMindsEgressApproval`、执行非幂等 `message.send` 并前台等待回复。
该形态与耐久任务协议（STARTED-before-POST、GET-only recovery、at-most-once
dispatch）结构性冲突，且 `/trust-lens/explain` 已固定返回 410。保留可构造的
工厂会让静态单发送者门禁（`tests/minds-single-sender.test.ts`）失去意义。

## 恢复方式

1. 本文件在 git 历史中完整保留（归档提交之前的任何提交）；
2. 或从本目录原样复制回 `apps/api/src/live-trust-lens.ts`；
3. 恢复即违反单发送者门禁与 ADR-012 固定服务授权模型，必须先以新 ADR
   推翻该决定并调整 `tests/minds-single-sender.test.ts`，否则根门为红。
