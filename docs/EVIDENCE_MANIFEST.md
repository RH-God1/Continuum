# RC1 Evidence Manifest（W6.3 scaffold）

> status: SCAFFOLD — knowable-now 字段已填；canary 相关字段为显式空槽。
> field-set note: 工作单引用「plan §L6.1 的全部字段」；按所有者 2026-08-25 裁定，
> 工作单引用的 plan 内容只能从工作单本身、`docs/JAM_REQUIREMENTS_VERBATIM.md`
> 与生成的回执推导。§L6.1 的精确字段清单不在这三个来源内 —— 本 scaffold 使用
> 从工作单可推导的字段集，**待 Moon 确认或补充 §L6.1 字段后定稿**（Handoff
> Report 待决项）。每个声明必须携带事实等级：VERIFIED_CURRENT /
> VERIFIED_HISTORICAL / SOURCE_ASSERTED_ONLY / NOT_CHECKED / STALE。

## 1. 身份与基线（knowable now）

| field | value | class |
|---|---|---|
| main_commit | `4bf0dd4`（未动） | VERIFIED_CURRENT |
| baseline_commit | `d07ee8e`（BASELINE_CURRENT_DIRTY_CANDIDATE） | VERIFIED_CURRENT |
| pre_baseline_fingerprint | `2965689856c3f0a02ae951b5d0f614cf3187cde772d90ab70fe205f0529c8f20` | VERIFIED_CURRENT（W1.1 重算精确匹配） |
| request_json_evidence | `EV-REQUEST-JSON-20260815` · SHA `1b3794ba…d054` · 外部 0600 归档束 | VERIFIED_CURRENT |
| broker_acl | `aclCurrent: true` @ 2026-08-25T05:05:56Z（W0，HTTP 200 ×2，keyExposed=false） | VERIFIED_CURRENT |
| cognition_balance_w0 | swarm 1204.33460779 · credits 101.03710004372192 | VERIFIED_HISTORICAL（2026-08-25T05:05Z 读数） |
| broker_acl_reread_20260826 | `channel.status` + `balance` + `usage` 三次 HTTP 200，`keychainAccessed: true`、`keyExposed: false`，无 macOS 提示（requestIds `scr_8ff8c023…`、`scr_0636b1c4…`、`scr_cae24c55…`；2026-08-25T18:12–18:20Z ≈ 08-26 02:1x Asia/Taipei） | VERIFIED_CURRENT |
| cognition_balance_reread_20260826 | swarm **1184.37683737** · credits 0.03710004372191657 · creditsMinted 57.01672133 · creditsStaged 1127.36011604（Δ vs 08-25：swarm −19.96、credits −101.00，两会话零 Continuum 付费调用；归因 `BACKLOG.md` B-008） | VERIFIED_CURRENT（读取时点） |
| ledger_reconciliation_first_pass | R3 §3 因果／计量首次对账（`docs/GROUND_TRUTH_STATEMENT.md` §11）：08-15T07:5xZ 后 Continuum 零发起；08-16…08-25 计量消耗全部非 Continuum 所致；08-12 五次 scratch-DB 发送（四次 COMPLETION_UNKNOWN）；credits −101.00 无用量对应（账户侧事件） | VERIFIED_CURRENT（只读读数） |

## 2. 测试与门禁（knowable now）

| field | value | class |
|---|---|---|
| c2_root_gate | worktree 全绿：root 168 + packages 937 = 1105，0 failed/skipped/todo | VERIFIED_CURRENT（receipt: `check_passed`, `desktopBuildEvidence: skipped_linked_worktree`） |
| c3_dry_run | `creator_dry_run_passed`，21 beats，零消耗，含两个 AFU beat、全停/重启、纠正纳入确认时刻清单 | VERIFIED_CURRENT（scripts/creator-demo-dry-run.ts 输出） |
| c3_dry_run_reexec_20260826 | 再执行：`creator_dry_run_passed`，21/21 beats，零消耗，`../continuum-dev` @ `b17d92e`，log SHA `9e421215…138a` | VERIFIED_CURRENT |
| w0_verify_run1_20260826 | `corepack pnpm verify` @ canonical `b17d92e`（0 dirty records）**FAIL**：身份腿（build evidence `4bf0dd4` ≠ HEAD）+ 根门禁 `file_registry_projection_stale`；log SHA `bf9f9363…dad2`；修复见 GROUND_TRUTH F1/F2 | VERIFIED_CURRENT（失败如实记录） |
| money_truth_tests | requestId 幂等回放 · STARTED 后 GET-only · 单次读失败有界恢复 · 确认时刻 head 漂移拒绝（AUTHORITY_HEAD_CHANGED）· 过期任务零发送（dispatch_expired） | VERIFIED_CURRENT |
| accessibility | tests/web-accessibility.test.ts 33/33（两主题计算对比度含内） | VERIFIED_CURRENT |
| w4_target_slice_20260826 | scene 2 dry run `creator_dry_run_passed` 22/22（自主准备触发、审计链 ALLOW under grant、代理清单含授权后纠正、人类确认、约束拒绝、重启后状态派生一致）；controller 295/295、api 71/71、root 178/178 | VERIFIED_CURRENT（确定性引擎、模拟传输，E4 已披露） |
| w4_live_variant | 真实 Mind 结算代理准备的清单 | NOT_CHECKED（待 canary；scene 2 的 live 变体） |
| w0_reexec_landing_gate_20260826 | run B `corepack pnpm status:generate` @ canonical `b17d92e` + 本提交暂存：PASS，root 168 + packages 950 = 1118，0 failed/skipped/todo，442 formal paths，`desktopBuildEvidence: executed`；log SHA `ca034e53…2d9e`。run C0 `corepack pnpm verify`（提交前，16 dirty records）PASS，log SHA `bf7dddf2…` | VERIFIED_CURRENT |

## 3. Canary（显式空槽 · 只能由 Moon 发起后填写）

| field | value | class |
|---|---|---|
| canary_session_a_taskId | —（空槽） | NOT_CHECKED |
| canary_session_b_taskId | —（空槽） | NOT_CHECKED |
| canary_hash_before_A / after_A / after_restart / after_B | —（4 空槽，命令见 docs/CANARY_RUNBOOK.md §4） | NOT_CHECKED |
| canary_cognition_spent | —（空槽） | NOT_CHECKED |
| live_creation_variant_delivery | —（空槽；未发生前 LIMITATIONS 如实标注 pending） | NOT_CHECKED |
| afu_flip_live_observation | —（空槽） | NOT_CHECKED |

## 4. 构建/安装/运行时身份（W4 执行后填写）

| field | value | class |
|---|---|---|
| rc1_tag_commit | `b17d92e`（lightweight tag；该修订未经门禁复验，见 LIMITATIONS #171；重指待 Moon，B-002） | VERIFIED_CURRENT（事实）/ 门禁 FAIL |
| build_identity_buildId / sourceCommit / sourceState | —（W4.3；要求 `identitySource: default` 且 `desktopBuildEvidence: executed`） | NOT_CHECKED |
| installed_identity_match | —（W4.3） | NOT_CHECKED |
| runtime_identity_bound | —（W4.4 `/api/status`） | NOT_CHECKED |
| codesign_verify | —（W4.3 `codesign --verify --strict`；`spctl` 拒绝将如实记录为 stated limitation） | NOT_CHECKED |

## 5. 2026-08-26 landing（Phase R 已执行 · canary 槽位在 C 之后回填）

| field | value | class |
|---|---|---|
| stale_pid_record_resolution | `api.pid`（PID 87298，sha256 `c4928ac0…`）经核验为陈旧记录后归档为 `api.pid.stale-20260826-222209`；零删除、零启动（D-024） | VERIFIED_CURRENT |
| restart_phase_r | Moon 经 LaunchServices 于 22:24:59 本地启动；PID **520**，`processStartedAt 2026-08-26T14:25:00.270Z`；t+0/t+144 s/t+173 s 同 PID 存活 | VERIFIED_CURRENT |
| runtime_identity_bound_20260826 | `/api/status` `identity.runtime.sourceCommit` == `identity.build.sourceCommit` == `dc5efc79537d9c1a127d25aac4428e63ca0ea602`；`authorityIntegrity: verified`、`journalTailAnchor: verified`、`issueCount 0`、READ_WRITE | VERIFIED_CURRENT |
| d020_gates_post_restart | Anchor `1f74a06e…` 不变；33/33 逻辑摘要 == F2；live DB 字节 `2a422655…` == F3 预测的重建哈希（逐字节 replay-and-compare） | VERIFIED_CURRENT |
| h2_cap_read_live_pid | 零写入 `probe.native_recall` prepare（HTTP 200；外部写 0 / Provider 消息 0 / 权威写 0；`externalReads []`）读得 `safetyPolicy.maxAttemptedSendsPerWindow = 3`；挑战于 14:37:52Z 自然过期，从未确认 | VERIFIED_CURRENT |
| balance_before_A | 读取通道 HTTP 200，`keyExposed:false`；数值仅存私有证据包 `C-balance-before.json`（D-022 #6） | VERIFIED_CURRENT（读取时点） |
| live_seed_precondition | Session A 前 `/creator-cards` = 0；需 Moon 在界面播种附录 A 六条 | VERIFIED_CURRENT |
| canary_session_a_taskId / canary_session_b_taskId / afu_flip_live_observation / canary_cognition_spent / live_creation_variant_delivery | —（C 之后由 `C-live-observation.jsonl` 与 after-B 读数回填；公开层以哈希替代 ID 与余额） | NOT_CHECKED |
| export_quickstart_proof_20260826 | 在公开导出副本（fresh history，commit `f20a750`）上执行 README quickstart：`corepack pnpm install --offline --frozen-lockfile`（exit 0；4 条 workspace bin 预链接 WARN，构建后消失）→ `corepack pnpm -r --workspace-concurrency=1 build`（exit 0）→ `corepack pnpm demo:scene1` → `creator_dry_run_passed`、22 beats、`zeroSpend: true`、端口 8791 释放；日志 `.agent-tmp/evidence-20260826/P3-export-runnability.log` | VERIFIED_CURRENT（确定性引擎，E4） |
| canary_session_a_taskId | `acn_f8f49732-abb3-4057-87ab-830165e49581`（`req_7d95e84a…`；confirmed 16:17:36.945Z；STARTED 16:17:48.419Z；COMPLETION_UNKNOWN 16:17:58.930Z `REPLY_NOT_FOUND`；settled_succeeded 16:20:16.093Z via `history_recovery`；5 bindings；cap 3） | VERIFIED_CURRENT（observer JSONL + live DB） |
| canary_session_b_taskId | `acn_e71e09e2-a61a-469c-82bc-53ab606693b2`（`req_bb1be0cc…`；confirmed 16:38:55.971Z；STARTED 16:39:12.165Z；COMPLETION_UNKNOWN 16:39:26.509Z；settled_succeeded 16:43:41.472Z via `history_recovery`；5 bindings；cap 3） | VERIFIED_CURRENT |
| afu_flip_live_observation | X 卡片于 16:20:17Z 由观察者记录为 `ready`，`advancedBy: mind · sim_f66e7442… @ 2026-08-26T16:20:16.093Z`（零人工输入；派生翻转） | VERIFIED_CURRENT |
| live_creation_variant_delivery | 两次 `creation.continue_work` 真实 Mind 结算（各 3 concepts；resultKind `simulation`、authorityEffect `none`）；LIMITATIONS #169 由 #177 取代 | VERIFIED_CURRENT |
| canary_cognition_spent | 计量侧：usage bucket 2026-08-26 +8.24701670 == −Δ`creditsMinted`（before-A → after-B，两次发送）；绝对余额仅存私有包（D-022 #6） | VERIFIED_CURRENT（读取时点） |
| canary_a2_replay_and_compare | 逻辑摘要 vs F2：preparations +2、mind_audit_events +6、simulations +2、notification outbox +2、outcome_observations +2、action_state +2；播种侧 +13 sources/records、+32 receipts、+65 memory events（含 incident 记录）；Anchor 前进至 `bc030a97…`，对副本 `journal-anchor verify` = verified / all_authority_journals / issues [] | VERIFIED_CURRENT |
| canary_incident_01 | 第一次确认在挑战过期后点击 → `CONFIRMATION_CHALLENGE_GONE`；只读核验零发送（Broker audit 效果通道自 14:00Z 起 0 次、usage 不变、计数器不变）；`C-incident-01-expired-challenge.md` | VERIFIED_CURRENT |
| canary_seed_operator_incident | 播种时误选 `memory.review.reject` ×7（含 4 次内容重放）；只读核验后以 `（重记）` 变体重新记录 1–4、按正确 scope 记录 5、新增 6，全部 `memory.review.approve`；7 条 rejected 记录只追加保留、对卡片与气闸无效 | VERIFIED_CURRENT |
| evidence_packet | 私有全层 `.agent-tmp/evidence-20260826/EVIDENCE_PACKET_FULL_20260826.md`；公开层 `docs/EVIDENCE_PACKET_PUBLIC_20260826.md`（ID→哈希标签、余额→标签、差额保留；由 `build-evidence-packet.mjs` 从实录文件生成） | VERIFIED_CURRENT |
| phase0_stop_20260827 | `kill -TERM 520` 17:35:39Z（0 open actions before）；`{"outcome":"stopping","signal":"SIGTERM"}`；0 listener / 0 process / 0 handles；cold hashes DB `80c2a242…` Anchor `bc030a97…`；`api.pid` → `api.pid.stale-20260827-013619` | VERIFIED_CURRENT |
| phase0_a2_cold | cold logical digests == post-canary digests（stop changed nothing）；vs F2 as D-027；`journal-anchor verify` on cold copies = verified / issues [] | VERIFIED_CURRENT |
| rc3_tag | annotated `rc3` → `dc5efc7`（created 2026-08-27；receipt = `docs/STATUS.md` in `dc5efc7`, PASS 1146） | VERIFIED_CURRENT |
