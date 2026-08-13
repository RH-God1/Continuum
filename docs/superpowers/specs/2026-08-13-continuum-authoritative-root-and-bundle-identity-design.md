# Continuum Authoritative Root 与 Bundle Identity 设计

> status: OWNER_CONFIRMED
> approval_source: project owner message on 2026-08-13 approving recommended scheme 1
> trust_scheme: `unsigned-local-v1`
> implementation_status: NOT_STARTED
> production_release_status: HARD_NO_GO
> independent_review: not_performed
> task_id: `CONTINUUM-TRUE-LANDING-20260813`

## 1. 决定与边界

Continuum 只有一个产品、一个 Authoritative Root 和一对 live DB/Anchor。仓库内
`apps/desktop/dist/Continuum.app` 是可重建的 build-evidence Bundle；
`/Users/r/Desktop/Continuum.app` 是面向所有者的 installed-launcher Bundle。它们是同一
产品的不同受管角色，不是两个 Continuum，也不得通过删除任意一个来制造“唯一性”。

第一阶段采用所有者明确批准的 `unsigned-local-v1`：

1. Launcher 内嵌 canonical Authoritative Root 和它的域分离 SHA-256 binding；
2. Bundle 内保存 deterministic Build Identity Record；
3. Gate 从调用方明确提供且已验证的 Authoritative Root 重新计算 Git、worktree、输入和
   输出证据，绝不把 Bundle 自述当作权威；
4. 文件系统使用 predicate-based total classification、subtree inheritance、显式
   override 和 mandatory `QUARANTINE` catch-all；
5. `QUARANTINE` 阻塞 Build、Install、Release 和 Authority Decision，不阻塞只读审查、
   测试或普通开发；
6. 第一阶段不加入 signing/notarization acceptance test，也不声称 code signing、
   notarization、恶意管理员抵抗或 Provider identity。

该方案的承诺是“在本机已知 Authoritative Root 下可重算的本地来源和组件完整性”。拥有
写权限的主动攻击者可以同时改源码、Gate 和 Bundle，因此它不是密码学发布证明。外部密钥
签名或 macOS codesign/CDHash 属于后续需另行决定的信任升级。

## 2. 权威对象与角色

### 2.1 唯一 Authoritative Root

一个 root 只有同时满足以下条件才成立：

- 输入路径为绝对路径，`lstat` 是非 symlink 目录，`realpath` 与输入一致；
- `git rev-parse --show-toplevel` 的 canonical 结果恰好等于该 root；
- 当前 checkout 的 `.git` 是该 root 的 Git 管理边界，且
  `git rev-parse --git-common-dir` canonical 解析到该 root 的 `.git`；
- 产品边界规则、必需入口和 live identity 结构检查通过；
- root 不是 Bundle Record、Launcher 或环境变量自行选出的路径。

Gate 的 trusted input 是调用者选择的 root；Bundle 只可被拿来与该 root 比较。正式脚本
默认使用脚本自身所在 Git top-level，测试可显式传入 disposable Git fixture。

### 2.2 两个受管 Bundle 角色

| role | registered location | purpose | release authority |
|---|---|---|---|
| `build_evidence` | `<root>/apps/desktop/dist/Continuum.app` | 可重复构建产物与构建证据 | 本身无发布授权 |
| `installed_launcher` | production default `/Users/r/Desktop/Continuum.app`; verifier context may register one disposable exact location for tests | 所有者启动入口 | 本身无发布授权 |

Whole-bundle copy 会同时复制 Record，因此 copy 本身不改变 product identity；位置不在注册
表中的 copy 必须分类为 `QUARANTINE`。只有外部 Gate 将 Bundle 与已知 root 和已注册角色
比较，才能给出 conforming 结论。

## 3. Build Identity Record

固定路径：

`Continuum.app/Contents/Resources/ContinuumBuildIdentity.json`

固定协议：

`continuum.product-identity.unsigned-local.v1`

Record 使用 UTF-8、LF、两个空格缩进、固定 key 顺序和结尾换行。任何未知 key、缺失 key、
错误类型、非 canonical digest、绝对输入路径、时间戳或 secret-bearing field 都失败关闭。

```ts
interface ContinuumBuildIdentityV1 {
  protocol: 'continuum.product-identity.unsigned-local.v1';
  productId: 'continuum';
  bundleIdentifier: 'app.continuum.desktop-launcher';
  bundleRole: 'build_evidence' | 'installed_launcher';
  authoritativeRootBinding: {
    canonicalPath: string;
    sha256: `sha256:${string}`;
  };
  sourceCommit: string; // exact 40/64 hex object id returned by Git
  sourceWorktreeState: {
    disposition: 'clean' | 'dirty';
    trackedDiffSha256: `sha256:${string}`;
    untrackedManifestSha256: `sha256:${string}`;
    untrackedFileCount: number;
    combinedSha256: `sha256:${string}`;
  };
  buildInputManifest: {
    protocol: 'continuum.desktop-build-input-manifest.v1';
    fileCount: number;
    sha256: `sha256:${string}`;
  };
  outputComponents: readonly {
    path: 'Contents/Info.plist' | 'Contents/MacOS/Continuum' | 'Contents/PkgInfo';
    mode: number;
    sha256: `sha256:${string}`;
  }[];
}
```

所有 `mode` 都是 `lstat().mode & 0o777` 的 POSIX permission bits，不是包含 file type 的
完整 `st_mode`。Library 失败使用带稳定 `code` 的 Error；CLI 再把它映射成结构化回执。

Record 不含生成时间、用户名、hostname、Keychain、API Key、私人 memory、DB/Anchor 内容、
环境变量或外部 Provider 响应。

### 3.1 Authoritative Root Binding

Binding 使用域分离输入：

`SHA256("continuum.authoritative-root-binding.v1\0" + canonicalRootUtf8)`

Launcher 同时内嵌 canonical path 与 digest。Gate 重新 render 官方 Launcher template，
比较完整 Launcher bytes，并独立重算 Binding。只复制 Record、只修改 Launcher root、或把
Bundle 与另一 root 配对都会失败。

### 3.2 Source Commit 与 Worktree State

`sourceCommit` 来自 root 内 `git rev-parse HEAD`。Worktree state 是 build 时可重算的本地
状态，不伪装成已提交来源：

- tracked diff 以 `git diff --binary --no-ext-diff HEAD -- <pathspec>` 的原始 bytes 计算；
- untracked 通过 `git ls-files --others --exclude-standard -z` 枚举，按 UTF-8 byte order
  排序后，对相对路径、文件类型、mode、size 和 content digest 建 manifest；
- 注册 build output subtree、`.git`、dependency/cache、coverage 和 `.agent-tmp` 不进入
  worktree state，避免 Record 自引用和临时测试噪声；
- archive、正式源码、文档、配置和未忽略的正式 untracked 文件进入状态；
- symlink 或无法读取的候选输入失败关闭，不跟随目标。

空 untracked manifest 也使用其独立的 manifest domain，不等于裸 `SHA256("")`。
`combinedSha256` 以 `continuum.source-worktree-state.v1` 为 domain，并对 disposition、tracked
digest、untracked digest、decimal file count 依次使用 UTF-8 byte-length prefix 聚合；禁止
JSON implementation order 或 delimiter ambiguity 变成隐式协议。

该字段让 dirty build 可被诚实识别和重算；它不把 dirty 状态描述成 clean commit。任何
源码状态改变会使旧 Bundle 变成 stale，需要重建/重装后才能用于 Install、Release 或
Authority Decision。

### 3.3 Build Input Manifest

Manifest 使用固定、源码拥有的路径集合，而不是信任 Record 提供路径：

- `apps/desktop/launcher-template.zsh`；
- `scripts/build-desktop-app.ts`；
- `scripts/lib/desktop-artifact.ts`；
- `scripts/lib/product-identity.ts`；
- root `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml` 和 TypeScript build contracts；
- `apps/desktop/launcher-template.zsh` 之外，Web static entry、API 的 `package.json`、
  `src/**` 与 `dist/**`；
- API runtime dependency closure 中每个 first-party workspace package 的 `package.json`、
  build config、`src/**` 与 `dist/**`。closure 必须从 workspace manifests 的依赖边重新求值，
  不能用手写“当前包名列表”静默漏掉未来依赖。

每项包含 repo-relative POSIX path、mode、size、SHA-256；按路径 UTF-8 byte order 排序，
用 length-prefixed canonical bytes 聚合。Record 只保存 file count 和 manifest digest，
Gate 必须从固定 predicate 重新枚举。任何漏读、额外 symlink、路径逃逸或集合漂移失败。
文件的 mtime、inode、Finder metadata 与 `com.apple.provenance` 等 xattr 不进入逻辑 payload
digest；mode 和 content bytes 进入。Metadata census 仍单独报告实际 xattr/ACL/flag 状态，
不得把 `com.apple.provenance` 误写成 Continuum 的签名或 provenance authority。

### 3.4 Output Component Digests

Record 自身不能对自身做非循环承诺。它对三个 pre-seal payload component 记录 path、mode
和 digest，Gate 逐项 `lstat`、拒绝 symlink、重算并要求集合完全相等。这样 Record 未变但
Launcher/Info.plist/PkgInfo 任一 byte 或 executable mode 被修改都会失败。

安装时 builder 先生成 role=`build_evidence` 的 bundle；安装副本必须重新生成仅
`bundleRole` 不同的 Record，再验证后原子发布。除 role 外两个 Bundle 的 root、commit、
worktree、input 和 output evidence 必须相同。

`unsigned-local-v1` 的 exact payload set 不接受 `_CodeSignature/`、
`embedded.provisionprofile` 或其他 signing/notarization envelope。出现这些对象不是“合法
差异”，而是 `UNSUPPORTED_SIGNING_ENVELOPE`；只有未来定义真实 signature/CDHash contract
并经所有者批准后才能改变。

## 4. Predicate-based total classification

Classification 是独立的确定性源码投影，不复用 Git tracked list 冒充 filesystem census。
它 no-follow 枚举已注册 root，并先给 subtree root 分类，再应用有限 override。每个发现的
对象必须得到恰好一个最终类别；没有 predicate 命中时强制进入 `QUARANTINE`。

### 4.1 Subtree categories

| category | root predicate | inherited behaviour |
|---|---|---|
| `AUTHORITATIVE_SOURCE` | 已知正式 top-level 文件及 `apps/`, `packages/`, `scripts/`, `tests/`, `docs/` | regular file/dir 继承；特殊对象走 override |
| `LIVE_AUTHORITY_DATA` | `data/live/` | 只允许已登记 DB/Anchor/identity/受控辅助文件；未知数据库类对象 quarantine |
| `GENERATED_ARTIFACT` | 已登记 `dist/`/coverage projection root | 只允许生成 regular objects；Bundle 走 override |
| `DEPENDENCY_CACHE` | exact `node_modules/` | subtree 作为一类报告，不逐文件 churn；不进入发布证据 |
| `SCRATCH` | exact `.agent-tmp/` | subtree 继承；nested `.git`、`.app`、SQLite/Anchor 和 product entry override |
| `ARCHIVE` | exact `archive/` | subtree 继承且只读语义；同样应用特殊对象 override |
| `GIT_ADMIN` | exact authoritative `.git/` | no-follow 分类为本 root Git metadata，不作产品内容扫描 |
| `REGISTERED_BUNDLE` | 两个 exact Bundle roots | 必须通过 Build Identity verifier |
| `LINKED_WORKTREE` | root 内或已登记 artifact root 内，且其 `.git` pointer 通过 common-dir 验证的 subtree root | subtree 继承为独立开发工作树，不成为 Continuum 产品输入 |
| `LEGAL_WORKTREE_POINTER` | `.git` regular pointer file whose target is under authoritative `.git/worktrees/` | 只分类 pointer 本身；worktree subtree 仍按其注册 root 分类 |
| `EVIDENCE` | 明确登记的恢复回执/构建验证输出 | 只读证据，不成为运行时权威 |
| `QUARANTINE` | mandatory catch-all 或 override failure | 不能进入 Build/Install/Release/Authority Decision |

### 4.2 Mandatory overrides

以下对象不得仅因父 subtree 是 SCRATCH/ARCHIVE/FORMAL 而被放行：

- 任意 `.git` directory：只有 authoritative `.git` 合法，其余 quarantine；
- 任意 `.git` pointer file：只在去除 CR/LF 后严格匹配单行 `gitdir: <path>`、no-follow
  canonical target 且目标位于 authoritative `.git/worktrees/` 时合法；解析失败、逃逸或
  指向其他 object database 均 quarantine；通过后其直接父目录成为 `LINKED_WORKTREE`
  subtree root，避免父级 catch-all 反过来误伤合法 pointer；
- 任意 `.app`：只有两个 exact registered Bundle roots 合法；
- 任意 SQLite/Anchor signature 或已知数据库扩展：只有登记的 live/disposable-test 范围
  合法，scratch/archive 中的真实产品 DB copy 默认 quarantine；
- 任意 Continuum product entry (`package.json` product name、Launcher、live identity、
  Broker manifest 等)：必须位于预期 subtree；
- symlink、socket、device、FIFO、hardlink count > 1、无法读取对象：除明确允许的测试
  fixture predicate 外均 quarantine。当前 source-driven census 已知 hardlink/ACL/resource
  fork/file flag 为 0；不存在的能力不作为阻塞条件，但每轮枚举仍报告实际元数据。

### 4.3 Blocking scope

| operation | quarantine effect |
|---|---|
| `audit`, `review`, `test`, `develop` | 返回完整 findings；不因 quarantine 禁止读取、测试或普通编辑 |
| `build` | 只要 source/build-input/目标 output 范围命中 quarantine 就阻塞；无关 archive observation 不阻塞 |
| `install` | source、build-evidence Bundle、install target 任一 quarantine 即阻塞 |
| `release` | 任意正式/注册 artifact quarantine 或 identity mismatch 均阻塞 |
| `authority_decision` | root、live authority、执行入口或所用 Bundle quarantine 即阻塞 |

Gate 输出必须明确 `blockingFor`，不得把 observation 文案当作布尔权威。

## 5. Deterministic projections 与 evidence receipts

分类清单、Capability 和 File Registry 是 source projection：

- 不包含 generation timestamp、absolute path、locale-sensitive order 或主机身份；
- canonical path 使用 repo-relative POSIX 表示；
- regenerate + byte diff 必须稳定；
- projection 不能引用 live DB、Keychain 或 Provider state。

真实命令、时间、机器、绝对 artifact path 和测试结果属于 append-only evidence receipt，
必须与 deterministic source projection 分离。`docs/STATUS.md` 当前混合了二者，实施阶段
必须把稳定的状态模型与运行回执拆分；历史回执保留，不能静默改写成源码事实。

## 6. Build / Install / Verify 数据流

```text
trusted root input
  -> validate Authoritative Root + total classification for operation
  -> compute commit/worktree/build-input evidence
  -> render launcher with root binding
  -> assemble pre-seal payload in sibling staging directory
  -> compute output component digests
  -> write canonical role-specific Build Identity Record
  -> verify staged Bundle from trusted root (Record treated as untrusted)
  -> atomically publish build_evidence
  -> optional install: copy payload, rewrite role, verify, atomically publish installed_launcher
  -> emit non-secret receipt
```

失败发生在 publish 前不得破坏旧 Bundle；publish 失败必须恢复旧 Bundle或准确报告保存位置。
Builder 只能清理自己在本次调用创建的 `.continuum-desktop-build-*` / install / rollback 临时
目录，不能删除用户文件或未识别目标。

首次迁移时，只有旧 `CFBundleIdentifier`、没有有效 Record 的 Bundle 仍是
`QUARANTINE`，不能被“仅凭 bundle id”直接认领。当前任务可依赖已验证、包含两个旧 Bundle
的 Reversibility baseline 执行一次显式 migration；一般 builder 必须拒绝不合规目标，除非
调用方同时提供并验证准确的 recovery/quarantine receipt。该例外只允许替换 exact registered
target，不允许通配、自动删除或把旧 Bundle 升格为可信来源。

## 7. Failure taxonomy

至少使用稳定 codes：

- `AUTHORITATIVE_ROOT_INVALID`
- `GIT_COMMON_DIR_MISMATCH`
- `WORKTREE_POINTER_INVALID`
- `PATH_CLASSIFICATION_QUARANTINED`
- `BUILD_INPUT_MANIFEST_DRIFT`
- `SOURCE_COMMIT_DRIFT`
- `SOURCE_WORKTREE_DRIFT`
- `ROOT_BINDING_MISMATCH`
- `BUILD_IDENTITY_SCHEMA_INVALID`
- `BUILD_IDENTITY_NON_CANONICAL`
- `OUTPUT_COMPONENT_SET_MISMATCH`
- `OUTPUT_COMPONENT_DIGEST_MISMATCH`
- `BUNDLE_ROLE_OR_LOCATION_MISMATCH`
- `UNSUPPORTED_SIGNING_ENVELOPE`

错误回执只包含相对路径、code、expected/actual digest 和操作范围，不输出 secret、私人正文、
完整环境或 Keychain 内容。

## 8. RED 验收矩阵

实现必须先在 disposable fixture 写出失败测试，至少覆盖：

1. 两个注册 Bundle 都指向同一 root，role 正确且 evidence 相同；
2. Record 未变而 payload component bytes/mode 被改时拒绝；
3. 复制 Record 到 wrong-root Launcher 或反向替换 Launcher 时拒绝；
4. Whole-bundle copy 到未注册 location 分类为 quarantine；
5. build input、HEAD 或正式 dirty worktree 任一改变时旧 Bundle stale；
6. Record 含 timestamp、absolute build-input path、未知 key、错误排序或非 canonical JSON 时拒绝；
7. `.agent-tmp`/`archive` 使用 subtree inheritance，不因普通临时文件阻塞 test/develop；
8. nested `.git` directory、无效/逃逸 worktree pointer、scratch `.app` 和 SQLite override 均
   quarantine；合法 pointer 只能解析到本 root `.git/worktrees/`；
9. classification regenerate 两次 byte-identical，且没有 timestamp/absolute root/locale drift；
10. signing/notarization envelope 在 v1 明确 unsupported；不存在“任意 bytes 差异也接受”的
    伪测试；
11. staged validation 失败保留旧 Bundle；安装 role 重写后仍需重新验证；
12. Gate 从 trusted root 重算所有值，测试不得用 Record 值作为 expected oracle。

## 9. 完成定义与非目标

Identity 功能只有在 RED→GREEN、定向回归、root gate、两个真实 Bundle 的同 root 验证和
文档投影固定点都通过后，才可标记 `OPERABLE_LOCAL_IDENTITY_GATE`。这仍不等于 Continuum
产品 `LANDED`；Minds durable task、Conflict/Impact、Continue Work、Colophon、Web UX、
安装、真实 GET/canary 和部署分别有独立门禁。

本设计不删除 Bundle、不迁移 live DB/Anchor、不读取 Keychain、不执行 Minds 请求、不安装、
不部署、不 stage/commit/push。
