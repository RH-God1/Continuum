# Continuum Authoritative Root 与 Bundle Identity 实施计划

> **For Codex:** 使用 `superpowers:test-driven-development`，每个行为先观察 RED，再写最小实现；每个阶段用当前 checkout 的真实输出复验。当前 dirty authoritative root 原地实施，不创建丢失未提交输入的 clean worktree，不 stage/commit/push。

**Goal:** 实现经所有者批准的 `unsigned-local-v1`，让唯一 Authoritative Root、build-evidence Bundle 和 installed-launcher Bundle 可由外部 Gate 统一重算验证，并以 total classification + mandatory quarantine 保护 Build/Install/Release/Authority Decision。

**Architecture:** 新建纯 `product-identity` library，集中 canonical hashing、Git state、build input、Bundle Record、Bundle verifier 和 filesystem classification。Desktop builder 只组装并调用该 library；root check 只消费 verifier 的结构化结果，不复制规则。分类 projection 与运行 evidence receipt 分离。

**Tech Stack:** Node.js/TypeScript、`node:test`、macOS `/usr/bin/plutil`、Git CLI（`shell:false`）、现有 pnpm monorepo gate。

**Approved design:** `../specs/2026-08-13-continuum-authoritative-root-and-bundle-identity-design.md`

**Recovery baseline:** `CONTINUUM-IDENTITY-REVERSIBILITY-20260812-235005-389850df` at `/Users/r/Backups/Continuum/Continuum（备份-可逆恢复点-非合规）__20260812-235005__CONTINUUM-IDENTITY-REPAIR-20260812__389850df/`

---

## Task 1: 锁定纯协议与 RED fixture

**Files:**

- Create: `scripts/lib/product-identity.ts`
- Create: `tests/product-identity.test.ts`
- Modify: `tests/desktop-launcher.test.ts`
- Test: `tests/product-identity.test.ts`

### Step 1: 写 Record/root-binding/output tamper RED

在 disposable Git repository 中 commit 最小 fixture，并保留可控 tracked/untracked state。测试
只从 trusted fixture root 计算 expected，不从待验证 Record 派生 expected。先覆盖：

- canonical root binding；
- clean/dirty source state；
- canonical Record round-trip；
- payload byte/mode tamper；
- wrong root/record copy；
- unknown key、timestamp、非 canonical JSON、symlink；
- registered role/location mismatch。

Run:

`node --test tests/product-identity.test.ts`

Expected: RED，因 module/symbol 尚不存在；保存准确失败摘要。

### Step 2: 实现最小 canonical protocol

实现 domain-separated length-prefixed hash、no-follow file manifest、Git command wrapper、
worktree state、workspace-manifest-derived API runtime dependency closure、Record
schema/parser/renderer 和 staged Bundle verifier。所有 command 使用 argv + `shell:false`；
所有 filesystem path 先做 containment 和 `lstat`。

### Step 3: 定向 GREEN 与相邻回归

Run:

- `node --test tests/product-identity.test.ts`
- `node --test tests/desktop-launcher.test.ts`
- `corepack pnpm run typecheck:tools`

Expected: 全绿；无 live DB、Keychain、network、installed Bundle mutation。

## Task 2: Total classification 与 operation blocking

**Files:**

- Modify: `scripts/lib/product-identity.ts`
- Create: `scripts/verify-product-identity.ts`
- Modify: `tests/product-identity.test.ts`
- Modify: `package.json`

### Step 1: 写 subtree/override/quarantine RED

Fixture 覆盖普通 formal/scratch/archive/cache subtree、未知 top-level、nested `.git`
directory、合法/逃逸/损坏 worktree pointer、未注册 `.app`、scratch SQLite、symlink、socket
metadata fixture（平台允许时）和 exact registered Bundle。断言每个发现 root/object 恰好一个
category，并分别验证 `audit/test/develop` 与 `build/install/release/authority_decision` 的
blocking scope。

Run: `node --test tests/product-identity.test.ts --test-name-pattern=classification`

Expected: RED。

### Step 2: 实现 root predicates、inheritance 与 override

对 dependency/cache subtree 只分类 root；对其他 subtree no-follow 枚举。mandatory catch-all
永远返回 QUARANTINE 而不是遗漏。worktree pointer 只接受 canonical target 位于
`<root>/.git/worktrees/`；通过的 pointer 将直接父目录提升为 `LINKED_WORKTREE` subtree，
不读取其他 object database。

### Step 3: 实现只读 CLI

`scripts/verify-product-identity.ts` 支持：

- `--operation audit|test|develop|build|install|release|authority-decision`；
- `--root <absolute>`（测试/明确操作者使用；默认脚本 Git root）；
- `--bundle <absolute> --role build_evidence|installed_launcher`；
- `--classification-projection` 输出 deterministic repo-relative JSON；
- `--check` 只比较，不写文件。

CLI 不接受跳过、force、trust-record、ignore-quarantine 或 signing acceptance 参数。

### Step 4: GREEN 与重复生成测试

Run 两次 projection 并 byte-compare；在不同 `LANG/TZ` 下输出相同，且不含 absolute root、
timestamp、HOME。

## Task 3: Desktop builder 生成和验证 Record

**Files:**

- Modify: `scripts/build-desktop-app.ts`
- Modify: `scripts/lib/desktop-artifact.ts`
- Modify: `tests/desktop-launcher.test.ts`
- Modify: `scripts/check.ts`

### Step 1: 写 builder RED

断言 staged Bundle 新增 Resources Record，Launcher 含显式 root binding，build role 正确；
install staging 重新写 installed role；任一 input/output/root/role drift 在 publish 前失败并保留
旧 Bundle。Fixture builder 必须使用真实 disposable Git root，不再接受无 Git source。

### Step 2: 接线 builder

Builder 顺序固定为 root/classification preflight → evidence compute → payload assemble → output
digest → Record → staged verify → atomic publish。Install 复制后改 role、重新 canonical render、
再 staged verify。旧 Bundle 缺失/损坏 Record 时默认拒绝；首次迁移只能在显式验证既有
Reversibility receipt 后替换 exact registered target。Receipt 只输出 protocol、roles、paths、
non-secret digests 和 warnings。

### Step 3: 接线 root artifact contract

`scripts/check.ts` 不再硬编码三文件自证；调用 shared verifier，并要求 dist exact set 为三个
payload + 一个 Record。Root check 的 `test` operation 对未授权 installed Bundle 只报告
状态，不因其 stale 阻断普通测试；release/install command 使用对应强 blocking operation。

### Step 4: RED→GREEN 与原子性回归

Run:

- `node --test tests/product-identity.test.ts tests/desktop-launcher.test.ts`
- `node scripts/check.ts --artifacts-only`
- `corepack pnpm run typecheck:tools`

## Task 4: Deterministic classification projection 与文档固定点

**Files:**

- Create: `docs/project-map/product-classification.json`
- Modify: `scripts/generate-file-registry.ts`
- Modify: `scripts/generate-status.ts`
- Modify: `scripts/verify-project-structure.ts`
- Modify: `tests/status-transcript.test.ts`
- Modify: `FILE_REGISTRY.md`
- Modify: `PROJECT_STRUCTURE.md`
- Modify: `docs/project-map/README.md`

### Step 1: 写 deterministic projection RED

断言 classification/file-registry projection 无 timestamp、absolute path、locale drift；连续生成
byte-identical。将 status source projection 与 run receipt 拆分：源码状态不带 wall-clock；
实际 gate receipt 进入任务 evidence 路径，不反写成伪源码事实。

### Step 2: 实现 generator/check 固定点

所有列表 UTF-8 byte order、POSIX repo-relative path、canonical JSON。更新 structure verifier
强制检查新协议文件、测试、projection 和索引。

### Step 3: 更新文档索引和追溯

更新 spec/plan index、project structure、registry 和 task evidence。必须保留恢复点创建回执
中真实使用的 `ATTACH + BEGIN EXCLUSIVE`；另在 snapshot 架构/测试说明中记录后续日常
verification snapshot 使用“独立 attached lock connection + `BEGIN IMMEDIATE` + 两个只读
Backup connection”。二者是不同操作，不得互相改写历史事实。

## Task 5: 真实两个 Bundle 的只读验证与受控构建边界

**Files:**

- Generated (only after local build authorization already implied by task): `apps/desktop/dist/Continuum.app/**`
- External install target: `/Users/r/Desktop/Continuum.app` (must wait for explicit install authorization)
- Evidence: task-local receipt path chosen before execution

### Step 1: 当前 root/build-evidence 重建

在定向测试绿后执行 `corepack pnpm run desktop:build`。这只替换仓库内可重建 dist Bundle，
不触碰 Desktop installed Bundle。随后以 `--operation build` 从真实 root 重算验证。

### Step 2: installed Bundle 只读审查

以 `--operation audit` 检查 Desktop Bundle。旧 Bundle 预计因缺 Record 或 source drift 而
NON_CONFORMING；这不是“第二产品”，也不通过删除处理。

### Step 3: 安装决策点

在精确报告 target、旧/new digest、恢复方式和无付费/无凭据效果后，等待所有者对
`desktop:install` 的具体批准。获批后 atomic install、验证两个角色和 dry-run start plan；
未获批时状态只能是 `AWAITING_USER_DECISION`，不能宣称安装完成。

## Task 6: 身份 Gate 全面审查

### Step 1: 严苛开发者审查

检查 schema/parser 对称性、TOCTOU 窗口、symlink/path containment、Git pointer、atomic
publish/rollback、canonical hashing、错误稳定性、secret leakage、重复规则和测试 oracle。

### Step 2: 严苛用户审查

验证用户仍看到一个 Continuum、两个角色说明清楚、错误能给出可执行修复、普通开发不被
无关 quarantine 锁死、旧 Bundle 不被误删。

### Step 3: 严苛评委审查

逐项对照批准方案、RED 矩阵和能力层级；明确 unsigned 边界，不把 local integrity 写成
cryptographic provenance。使用 same-system subagent 只能称 peer review，不能称 independent。

### Step 4: 回归

Run:

- identity/desktop/boundary/status tests；
- tools typecheck；
- artifacts-only；
- 最终 root `CI=true corepack pnpm check`（只在后续产品修复全部完成时作为整体验证）。

Identity 阶段完成状态最多为 `OPERABLE_LOCAL_IDENTITY_GATE`；Continuum 整体仍须继续
Impact/Conflict、Web、Minds durable A→D、Continue Work/Colophon 和外部授权门禁。
