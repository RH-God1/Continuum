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
