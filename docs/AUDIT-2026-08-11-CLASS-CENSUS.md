# Continuum — root-cause class census

> generated: 2026-08-11 · method: for each defect class, enumerate the FULL population and classify every member
> `independent_review: not_performed` — one execution agent

> **Remediation notice (2026-08-11).** This file is the immutable findings census
> against its recorded input bytes, not a current unresolved-defect counter. Task
> `CONTINUUM-MINDS-FULL-LANDING-20260811` used all 142 `DEFECT` members across the
> nine classes as repair input, changed the affected code/contracts/tests/docs, and
> reran the current 358-path/783-test root gate. Current closure evidence and the
> nine-class remediation matrix are in `docs/TEST_REPORT.md` §14. The original
> classifications below are intentionally retained for auditability; they were not
> silently relabelled as an independent re-audit. `independent_review: not_performed`.

Each class states a reproducible enumeration command, so the denominator is auditable.
A finding without a denominator is a bug report; a finding with one tells you whether the class is closed.

| class | population | safe | risky | DEFECT | unknown | structurally closed? |
|---|---|---|---|---|---|---|
| Scanners, gates and structural checks with exclusion blind s | 95 | 63 | 23 | **9** | 0 | NO |
| Obligations declared centrally in CAPABILITY_REGISTRY but en | 260 | 213 | 5 | **42** | 0 | NO |
| Derived layers that can silently diverge from their source | 43 | 21 | 4 | **18** | 0 | NO |
| Optional parameters that are mandatory for safety (optional  | 85 | 81 | 2 | **2** | 0 | NO |
| Duplicated implementations of one canonical rule | 39 | 15 | 18 | **6** | 0 | NO |
| State transitions no test crosses, and unreachable/dead stat | 153 | 42 | 53 | **58** | 0 | NO |
| Recovery / repair / reset / rebuild / bootstrap / force path | 31 | 17 | 11 | **3** | 0 | NO |
| Documentation claiming a control the implementation does not | 111 | 38 | 5 | **3** | 65 | NO |
| Real (non-test) callers still exercising an older contract | 30 | 25 | 3 | **1** | 1 | NO |
| **TOTAL** | **847** | 515 | 124 | **142** | 66 | |

---

## Scanners, gates and structural checks with exclusion blind spots (every exclusion/skip/ignore entry, plus every gate whose stated claim is broader than what it inspects)

**Population 95** — safe 63, risky 23, defect 9, unknown 0

**How the population was enumerated**

```
Repo root /Users/r/Documents/ChatGPT/香港黑马, read-only. (1) Code-level exclusion sites in the verification surface: `grep -nIE 'ignore|exclude|skip|exempt|allowlist|whitelist|sanctioned|omit|filter\(|\bcontinue\b|startsWith|endsWith|includes\(' scripts/*.ts scripts/lib/*.ts tests/*.ts` — every hit hand-triaged to keep only entries that remove something from a gate's inspection scope (domain-logic `excluded` fields in packages/agency etc. are a different class and are out of population). (2) Config-level scoping entries: `git ls-files | grep -E 'vitest\.config\.ts$|tsconfig(\.build)?\.json$|^\.gitignore$|^package\.json$|^pnpm-workspace\.yaml$'` → 15 vitest `include`, 15 tsconfig.json `include`, 15 tsconfig.build.json `exclude`, 12 .gitignore lines (11 patterns + blank), 3 root `--if-present` flags, 1 workspace glob pair. (3) Whole-repo typecheck coverage gap measured mechanically: `for f in $(git ls-files | grep -E 'tsconfig\.json$' | grep -v base); do ./node_modules/.bin/tsc -p "$f" --showConfig; done` → union of resolved `files` = 186; `git ls-files '*.ts' | wc -l` = 214; difference 28. (4) Inverse-claim members (gate message/test name broader than inspection) added from the same three sweeps. Totals: 12 repository-boundary + 5 verify-project-structure + 2 test-inventory + 2 status-transcript + 5 check.ts + 1 sqlite-verification-snapshot + 1 generate-capability-docs + 3 review-packet test + 11 .gitignore + 15 vitest + 15 tsconfig + 15 tsconfig.build + 3 --if-present + 1 typech
```

**Systemic conclusion**

NOT structurally closed — only closed at the instance we removed. The seed fix relocated the 133MB predecessor checkout out of `.agent-tmp`; `.agent-tmp` is still entry #1 of `ignoredNames` (scripts/lib/repository-boundary.ts:18) and ARCHIVE_MANIFEST.md:37 says so in as many words ("`ignoredNames` 含 `.agent-tmp`，因此 `verify:boundary` 的仓库独立性不变式**看不到**这个目录"). The class has three distinct mechanisms and all three are still open. (a) Directory ignore-lists: a single fixture planted one file behind each of the six `ignoredNames` entries plus `data/` and got 14 of 15 planted files INVISIBLE with only the positive control reported. (b) Extension allowlists: `runtimeTextExtensions`/`severanceTextExtensions` are opt-in sets, so any extensionless file is unread — `.gitignore` is a tracked root manifest and the gate's own violation text claims it covers "root manifests". The guard test `tests/repository-boundary.test.ts:150` is titled "scans every current formal source extension" but its assertion list is a hand copy of the constant, so it agrees by construction and can never see a new or extensionless format — this is why the hole survived. (c) Scope-narrower-than-claim: no tsconfig project includes `scripts/**` or `tests/**`, so 28 of 214 tracked .ts files — every gate script including repository-boundary.ts itself — are typechecked by nothing; `tsc` over exactly those 28 files under the repo's own tsconfig.base reports 16 real strict-mode errors today under a green 747-test gate. The general shape: every one of these gates enumerates what to SKIP (or what to INCLUDE by literal list) and none of them enumerates what it FAILED TO REACH. A structural fix is to make each scanner emit its skipped/unreadable set as gate output and assert that set against a derived expectation, rather than restating the constant. None of these are in docs/LIMITATIONS.md (129 entries; #68 discusses per-package typecheck but never that scripts/ and tests/ are outside every project).

### Non-SAFE members (32)

- **[DEFECT·high]** `repository-boundary ignoredNames '.agent-tmp'` — `scripts/lib/repository-boundary.ts:18`
  - SEED (already known/relocated, not closed): gate message claims the severed name may not appear 'anywhere in the live tree' while an entire live top-level directory is skipped.
  - *scenario:* Any predecessor-named checkout, script or DB copy under .agent-tmp is invisible to verify:boundary; the relocation fixed the instance, the ignore entry is still first in the list.
  - *fix:* Do not skip; scan .agent-tmp and report it as a separate, non-blocking 'scratch' violation class so it is visible instead of absent.
- **[DEFECT·high]** `repository-boundary ignoredNames 'dist'` — `scripts/lib/repository-boundary.ts:22`
  - dist/ is the shipped artifact, not merely generated: apps/desktop/dist/Continuum.app is what `pnpm desktop:install` copies to the user's Desktop, and it is not compiler output of any tsconfig.build.json.
  - *scenario:* A severed name or a predecessor filesystem path baked into apps/desktop/dist/Continuum.app/Contents/MacOS/Continuum passes verify:boundary (dist ignored), passes verify:structure (dist/ is gitignored so it is not in the git-derived inventory), and passes check.ts's artifact-drift gate (apps/desktop has no tsconfig.build.json). Triple-blind, and the launcher is extensionless so even without the dist ignore it would not be text-scanned.
  - *fix:* Scan dist/ for the two markers (source is scanned, so a clean src cannot produce a dirty dist — a hit means a non-generated or tampered artifact), and give apps/desktop a declared artifact contract so check.ts covers its dist.
- **[DEFECT·high]** `repository-boundary isStoredData ('data' / 'data/')` — `scripts/lib/repository-boundary.ts:220`
  - The exemption is far broader than its own stated justification: the comment at line 27-30 justifies it for events sealed before 2026-08-06 carrying the frozen wire literal, yet the code exempts all of data/ from BOTH the severed-name scan AND the entirely unrelated FORBIDDEN_SOURCE_REFERENCE scan — even though containsSeveredName() already strips the sanctioned literal and would have passed sealed data anyway.
  - *scenario:* data/live/live-identity.json is live configuration (not sealed events) holding databasePath and journalAnchorPath. If databasePath were repointed at the forbidden external-checkout marker assembled by the detector, the detector fires on the text but the gate never reads the file and reports no_runtime_external_source_reference PASS.
  - *fix:* Narrow the exemption to what the comment justifies: scan data/ text with the sanctioned-literal strip already in containsSeveredName, and exempt nothing from containsForbiddenSourceReference. Exempt only binary/DB blobs by extension.
- **[DEFECT·medium]** `repository-boundary runtimeTextExtensions allowlist` — `scripts/lib/repository-boundary.ts:32`
  - Opt-in extension set; extname('') files are never read at all, yet the gate's violation text claims coverage of 'code, config, scripts, tests, docs, root manifests'.
  - *scenario:* A predecessor path in .npmrc, Makefile, Dockerfile, a git hook, config.toml or .gitignore is invisible. .gitignore is the one such file that actually exists tracked in the formal tree today — a root manifest the message explicitly claims to cover.
  - *fix:* Invert the rule: read every file, skip by detected binary content (NUL byte / size cap), and emit the skipped set in the gate's JSON output.
- **[DEFECT·medium]** `repository-boundary severanceTextExtensions allowlist` — `scripts/lib/repository-boundary.ts:57`
  - Same opt-in mechanism for the SEVERED_NAME_PRESENT scan; ADR-004 §3 zero-tolerance is enforced only over 25 chosen extensions.
  - *scenario:* an ignore rule for severed-predecessor outputs, or a severed name in a Makefile target, is never read; the gate reports no_severed_predecessor_name PASS.
  - *fix:* Same as runtimeTextExtensions: content-based skip, and report the skipped set.
- **[DEFECT·high]** `test-inventory discoverNodeTestFiles entry.isFile()` — `scripts/lib/test-inventory.ts:14`
  - The module exists precisely to stop silent test loss ('an empty glob is a failure'), but it only detects TOTAL loss: any root test in a subdirectory of tests/ is never discovered and never runs, in both `pnpm check` and `pnpm test`.
  - *scenario:* Someone files tests/colophon/seal.test.ts. `node --test` is spawned with the top-level files only, the failing nested test never executes, the gate stays green, and generate-status.ts writes the reduced total into docs/STATUS.md as authoritative evidence.
  - *fix:* Recurse with readdirSync(dir,{recursive:true}) (or an explicit walk) and assert the discovered count against the git-tracked count of tests/**/*.test.ts.
- **[DEFECT·medium]** `check.ts verifyCompilerArtifacts tsconfig.build.json existence gate` — `scripts/check.ts:77`
  - The artifact-drift gate silently skips any apps/* or packages/* directory without tsconfig.build.json — including the one directory that ships a dist to the user's Desktop.
  - *scenario:* apps/desktop/dist/Continuum.app goes stale or is tampered with; `check_compiler_artifact_drift` never inspects it because apps/desktop has no tsconfig.build.json, and neither the boundary gate (dist ignored) nor verify:structure (dist gitignored) sees it either.
  - *fix:* Fail (or explicitly report) when a directory under apps/ or packages/ has a dist/ but no declared build contract, instead of `continue`.
- **[DEFECT·high]** `No tsconfig project includes scripts/** or tests/** (whole-repo typecheck gap)` — `package.json:27`
  - `pnpm typecheck` is `pnpm -r --if-present typecheck`, i.e. only workspace members; scripts/ and tests/ are in no workspace member and in no tsconfig include, so 28 of 214 tracked .ts files — every gate script, including repository-boundary.ts and check.ts — are typechecked by nothing. node runs them by type-stripping, so errors surface only at runtime.
  - *scenario:* A strict-mode defect in a gate script ships under a green gate. It already has: `'templateState' is possibly undefined` in the desktop build script and 7 implicit-any parameters in live-minds.ts exist right now under a PASS gate and 747 green tests.
  - *fix:* Add tsconfig.tools.json covering scripts/** and tests/** with allowImportingTsExtensions, run it as a check step in scripts/check.ts, and fix the 16 existing errors.
- **[DEFECT·low]** `repository-boundary.test 'scans every current formal source extension'` — `tests/repository-boundary.test.ts:150`
  - Guard test restates the constant instead of deriving from the tree: the assertion list is a hand copy of runtimeTextExtensions, so it agrees by construction and can never fail when a new format lands or when a file has no extension. This is the reason the extension holes above went unnoticed.
  - *scenario:* A .toml config or an extensionless root manifest is added; the test named 'scans every current formal source extension' still passes while the scanner never reads it. Already true for the tracked .gitignore.
  - *fix:* Derive the assertion from `git ls-files`: every distinct extension (and the extensionless set) present in apps/ packages/ scripts/ tests/ and the root must be covered by severanceTextExtensions, or explicitly listed in a reviewed BINARY_EXEMPT set.
- **[RISKY·medium]** `repository-boundary ignoredNames 'archive'` — `scripts/lib/repository-boundary.ts:20`
  - Sanctioned by ADR-004 §5 ('归档内容不参与任何验证'), but the gate message says 'anywhere in the live tree'; currently vacuous because archive/ was moved out of the repo entirely.
  - *scenario:* Anyone recreating archive/ instantly gets an unscanned live top-level directory back, with no gate diagnostic that the exclusion became live again.
  - *fix:* Scan archive/ and emit an ARCHIVED_SEVERED_NAME informational code rather than skipping it, so the exclusion is visible when it becomes non-vacuous.
- **[RISKY·low]** `repository-boundary SANCTIONED_FROZEN_WIRE_LITERAL global strip` — `scripts/lib/repository-boundary.ts:118`
  - containsSeveredName strips every occurrence of the literal from every file before scanning; the scanner cannot distinguish read-path compatibility from a new writer emitting it. ADR-004 §4 documents this as intentional.
  - *scenario:* New code that WRITES the frozen schema tag (which ADR-004 §4 says must never happen again) is indistinguishable from the read-path constant.
  - *fix:* Allow the literal only where FROZEN_V1_EVENT_SCHEMA_VERSION is declared; elsewhere require it to be referenced by symbol, not by string.
- **[RISKY·medium]** `repository-boundary walkFiles readdirSync catch -> return []` — `scripts/lib/repository-boundary.ts:102`
  - An unreadable directory yields zero files silently and the audit reports PASS with no note — 'a check that cannot run is not a failing check' in the one place the repo already learned that lesson elsewhere (scripts/check.ts:180).
  - *scenario:* A permission-denied subtree (or a directory that disappears mid-walk) contributes nothing and the gate prints outcome:passed with checked_invariants listing no_severed_predecessor_name.
  - *fix:* Collect unreadable paths and surface them as a WALK_INCOMPLETE violation.
- **[RISKY·low]** `verify-project-structure git ls-files --others --exclude-standard` — `scripts/verify-project-structure.ts:97`
  - untracked_paths_seen is reported but never validated, and --exclude-standard drops all gitignored-but-live content (data/, dist/, .agent-tmp/) from both numbers.
  - *scenario:* A 133MB foreign checkout under an ignored path contributes 0 to both tracked_paths_seen and untracked_paths_seen; the structure gate's output gives an operator no signal it exists.
  - *fix:* Also report `git status --ignored --porcelain` directory counts, or at least the byte size of ignored top-level trees.
- **[RISKY·medium]** `verify-project-structure existsSync-only inventory check` — `scripts/verify-project-structure.ts:153`
  - Inverse claim: the gate key is `formal_paths_checked` (honest) but docs/STATUS.md renders it as 'formal structure paths verified: 336'; the only thing verified is that the inode exists.
  - *scenario:* A tracked file truncated to 0 bytes, or wholly replaced, passes verify:structure and is counted in the 336 that STATUS.md calls 'verified'.
  - *fix:* Either compare against `git diff --stat HEAD -- <path>`/blob hashes, or reword the STATUS projection to 'paths present'.
- **[RISKY·low]** `verify-project-structure latestVerifiedRetainedBackup row filter` — `scripts/verify-project-structure.ts:118`
  - Rows not starting '| `', or lacking `VERIFIED`/`RETAIN`, are skipped silently; total skip fails closed but partial skip can silently select an older backup.
  - *scenario:* The newest verified backup's manifest row gets reformatted; that row is dropped, an older id becomes 'latest', and if FILE_REGISTRY.md still points at the older id the gate reports the pointer fresh while a newer verified backup exists.
  - *fix:* Count parsed vs table rows and fail on any unparsed row inside the table.
- **[RISKY·low]** `test-inventory '.test.ts' suffix filter` — `scripts/lib/test-inventory.ts:14`
  - `.test.tsx`, `.test.mts`, `.spec.ts` under tests/ are silently not discovered; none exist today.
  - *scenario:* A root test written as tests/x.spec.ts never runs and never reduces any reported number.
  - *fix:* Accept /\.(test|spec)\.[cm]?tsx?$/ or assert the tests/ directory contains nothing test-shaped that was not discovered.
- **[RISKY·medium]** `status-transcript: --if-present suite disappearance` — `scripts/lib/status-transcript.ts:86`
  - parsingComplete requires packageSuites.length === vitestFileSummaryCount; a package that loses its `test` script produces neither, so both counters fall together and the check still says complete.
  - *scenario:* packages/controller's test script is dropped; `pnpm -r --if-present test` skips it, docs/STATUS.md silently reports '14 suites' and a smaller total as the authoritative projection, with no failure anywhere.
  - *fix:* Pass the workspace member count into the parser and require packageSuites.length === (members declaring a test script), asserted against pnpm-workspace globs.
- **[RISKY·low]** `check.ts verifyCompilerArtifacts parents ['apps','packages']` — `scripts/check.ts:72`
  - Hardcoded parent list; scripts/, tests/, docs/ are never inspected for artifact drift (vacuous today since none has a dist/).
  - *scenario:* A future top-level directory that emits compiler output is never checked for orphan/stale artifacts, and the artifact gate reports no drift.
  - *fix:* Discover build contracts by globbing */tsconfig.build.json from the root rather than naming two parents.
- **[RISKY·low]** `check.ts compilerOutputStem() === null -> continue` — `scripts/check.ts:104`
  - Any dist/ file that is not .js/.js.map/.d.ts/.d.ts.map is skipped, so it can never be reported as an orphan under the message `check_compiler_artifact_drift`.
  - *scenario:* A copied asset, a leftover binary, or a hand-edited .json inside a package dist/ persists forever with no drift report.
  - *fix:* Report unrecognized dist entries as `unexpected:` rather than skipping them.
- **[RISKY·low]** `check.ts scratchSnapshot scoped to .agent-tmp` — `scripts/check.ts:10`
  - `check_scratch_residue_detected` claims residue detection, but only .agent-tmp is snapshotted; four test files write under os.tmpdir() and nothing watches the repo root or data/.
  - *scenario:* A test or gate step leaves a directory in os.tmpdir() (or writes a stray file into the repo root) and the residue gate reports nothing.
  - *fix:* Snapshot the repo root (excluding known dirs) as well, and require gate-owned temp work to live under .agent-tmp so the existing snapshot is actually complete.
- **[RISKY·medium]** `sqlite-verification-snapshot temp parent fixed at .agent-tmp` — `scripts/lib/sqlite-verification-snapshot.ts:44`
  - Transactionally consistent copies of the live database and the journal anchor are written into the one directory the boundary gate is blind to.
  - *scenario:* `journal-anchor verify` leaves (on a crash before cleanup) a full copy of data/live/continuum.sqlite under .agent-tmp; verify:boundary cannot see it, and .gitignore keeps it out of verify:structure. Real residue of exactly this shape already exists: .agent-tmp/continuum-real-db-rehearsal.0gCi64/continuum.sqlite.
  - *fix:* Keep the location, but make .agent-tmp scannable (see the first member) so live-DB copies are visible rather than exempt.
- **[RISKY·low]** `review-packet test: assert entries.length >= 30` — `tests/colophon-seal-implementation-review.test.ts:58`
  - Inverse claim: message says 'review packet does not cover the implementation surface' but the 31-entry requiredReviewFiles loop already forces >=31, so the count assertion is dead and can never detect a shrunk manifest.
  - *scenario:* 47 of the 78 manifest entries are deleted, leaving exactly the 31 required; the test passes and asserts the packet covers the implementation surface.
  - *fix:* Replace the magic 30 with a derived expectation (every tracked file under packages/colophon-seal, apps/colophon-verifier and the named controller/storage files).
- **[RISKY·medium]** `review-packet test: frozen requiredReviewFiles allowlist` — `tests/colophon-seal-implementation-review.test.ts:10`
  - Hand-maintained 31-entry list, not derived from the tree, while the test title claims it 'pins the exact reviewed source bytes'. It happens to be complete today (all 16 packages/colophon-seal/src/*.ts appear in the manifest).
  - *scenario:* A new packages/colophon-seal/src/kdf.ts lands; it is neither in requiredReviewFiles nor in the manifest, so no byte of it is pinned and the frozen-evidence test still passes and still asserts coverage.
  - *fix:* Derive requiredReviewFiles from `git ls-files packages/colophon-seal apps/colophon-verifier` at test time and fail on any tracked file absent from the manifest.
- **[RISKY·medium]** `.gitignore '.agent-tmp/'` — `.gitignore:1`
  - Compounds the ignoredNames entry: the same tree is also outside verify-project-structure's git-derived inventory, so nothing counts or sizes it.
- **[RISKY·medium]** `.gitignore 'dist/'` — `.gitignore:3`
  - Compounds ignoredNames 'dist' and check.ts's build-contract gate: apps/desktop/dist is excluded from all three, and it is the artifact installed to the Desktop.
- **[RISKY·low]** `.gitignore 'data/*' (+ !data/README.md)` — `.gitignore:11`
  - Correct for live state, but combined with isStoredData it means live-identity.json — a configuration file, not sealed events — is outside both the boundary gate and the structure inventory.
- **[RISKY·medium]** `root package.json build '--if-present'` — `package.json:12`
  - A workspace member that loses its build script is silently skipped and `pnpm -r` exits 0; the missing dist then surfaces as a downstream import error, not as a build gate failure.
- **[RISKY·high]** `root package.json test '--if-present'` — `package.json:26`
  - The strongest silent-skip in the gate: deleting a package's `test` script removes its entire suite with no failure, and both status-transcript counters shrink together so docs/STATUS.md still reports parsingComplete.
- **[RISKY·medium]** `root package.json typecheck '--if-present'` — `package.json:27`
  - Same shape for typecheck; combined with the scripts/tests gap this is why the 16 strict-mode errors are invisible.
- **[RISKY·medium]** `pnpm-workspace.yaml globs apps/* packages/*` — `pnpm-workspace.yaml:2`
  - A directory without package.json is not a workspace member at all, so `-r` never reaches it — apps/web, apps/desktop and packages/demo-data are outside build, test and typecheck entirely; apps/web/index.html (~3,500 lines of live UI JavaScript) is covered only by the single root test tests/web-accessibility.test.ts.
  - *scenario:* UI logic in apps/web/index.html regresses in a way tests/web-accessibility.test.ts does not assert; nothing else in the gate executes or checks it.
  - *fix:* Assert in a root test that every directory under apps/ and packages/ either has a package.json or is listed in a reviewed NON_WORKSPACE set with a reason.
- **[RISKY·low]** `test-inventory.test 'files.length >= 2'` — `tests/test-inventory.test.ts:15`
  - Count claim far weaker than the state it guards: 10 root test files exist; 8 could vanish and this assertion still passes.
  - *scenario:* Root tests are moved into subdirectories (see the DEFECT above); requireNodeTestFiles returns 2 and the guard test that exists to protect discovery reports success.
  - *fix:* Assert equality against `git ls-files 'tests/**/*.test.ts'`.
- **[RISKY·low]** `build-orchestration.test doesNotMatch(/['pnpm', ['--filter'/)` — `tests/build-orchestration.test.ts:52`
  - Claims 'the root gate must discover workspace packages instead of maintaining a stale package list' but proves it by grepping check.ts's source text; the discovery is never executed, and `--if-present` reintroduces exactly the stale-list failure mode by another route.
  - *scenario:* check.ts keeps `-r --if-present` (passing this test) while a package silently drops out of the recursive run — the 'stale list' outcome the test says it prevents.
  - *fix:* Execute `pnpm -r ls --depth -1 --json` and assert the member set equals the pnpm-workspace glob expansion, and that every member declares build/test/typecheck.

---

## Obligations declared centrally in CAPABILITY_REGISTRY but enforced only at entry points (or nowhere)

**Population 260** — safe 213, risky 5, defect 42, unknown 0

**How the population was enumerated**

```
node --input-type=module -e "import {CAPABILITY_REGISTRY} from '/Users/r/Documents/ChatGPT/香港黑马/packages/controller/dist/src/capabilities.js'; const F=['obligations.decisionTtlMs','obligations.rateLimitPerDay','obligations.notifyOwner','obligations.requireRenderedContextHash','requiredApprover','allowedPrincipals','taintCap','prerequisiteState','idempotencyRule','failureRecovery']; console.log(CAPABILITY_REGISTRY.length*F.length)"  ->  POPULATION = 260 = 26 capabilities x 10 enforceable fields. Registry completeness cross-checked against source: grep -c "    capabilityId: '" packages/controller/src/capabilities.ts = 26; capabilities.ts:748 throws on duplicate IDs, and CAPABILITY_REGISTRY is the sole source consumed by policy.ts, proposal-gate.ts, agency-desk.ts, critic.ts, apps/api/src/server.ts and scripts/generate-capability-docs.ts (grep -rln CAPABILITY_REGISTRY). Field list = every readonly field of CapabilityDefinition (capabilities.ts:20-55) that states an enforceable promise; excluded as purely descriptive: capabilityId, title, summary, effectDomain, reversibility, taintSensitive (a flag on taintCap, counted with it), dispatch, inputContract, outputContract, expectedEvents.
```

**Systemic conclusion**

NOT structurally closed — closed only where we looked. The seed fix (renderedContextSha256 equality moved into the gate) closed the check for 10 of the 20 capabilities that declare it; the other 10 (all Colophon) compare the confirmation hash against a presentation field the CALLER put in the execution input, so the gate verifies self-consistency rather than authority (probe 4: a project titled 霓虹花园 landed while the receipt permanently attests the human was shown 一个完全不同的项目). Three structural properties keep the class open: (1) There is no central assertion anywhere that a declared obligation was discharged. #insertGateReceiptInTransaction (store.ts:6630) writes the receipt without checking that a non-null rateLimitPerDay was consumed, that notifyOwner produced a notice, or that requireRenderedContextHash was compared against authority. rateLimitPerDay is consumed in 5 of the 9 gate-receipt commit paths — exactly the 5 whose capabilities happen to declare a cap today; a cap added to any memory.* or colophon.* capability would bound nothing, silently, and no test would fail. (2) The registry field requiredApprover: 'owner_human' (22 of 26 capabilities) has no owner-identity enforcement in the gate at all. The gate DOES require the registered workspace operator — but only for non-human principals (proposal-gate.ts:1423-1431). For human principals it only checks confirmedBy === the proposing principalId (line 1413), and the "who is the owner" decision is re-made independently in three entry points (apps/api/src/server.ts:691, apps/worker/src/main.ts:183, scripts/live-minds.ts:838/925/1389), each reading CONTINUUM_OPERATOR_USER_ID with no cross-check against listMindsPrincipalBindings. (3) The two dedicated-flow capabilities are pure declaration: grep shows the strings 'source.capture' and 'recall.answer' appear nowhere outside capabilities.ts and generated docs, so 7 machine-readable fields x 2 capabilities are read by no code — including recall.answer's taintCap: SIMULATION_ONLY on an external_egress/irreversible capability, while GroundedRecallController selects evidence by status==='active' and scope only, with zero provenance references in the file. The prose fields behave the same way: prerequisiteState/idempotencyRule/failureRecovery are only length-checked (>4, >10 chars) by proposal-gate.test.ts:640 and behavioral-ci.test.ts:492, so a stated precondition that nothing asserts (agency.repair.propose's "corrected object exists in this workspace" — asserted only in AgencyDeskController, bypassed by POST /agency/declare, probe 5) passes CI unchanged. The one test that exists to catch this exact class — behavioral-ci.test.ts:517 "never declares an obligation the dispatch path cannot discharge" — checks only dispatch === 'gate', so attention.emit (notifyOwner: true, gate-dispatched, but excluded by notifiableCapability at attention-rules.ts:25-28) passes while producing zero notices for any input, forever (probe 2). Suggested structural close: deriv

### Non-SAFE members (47)

- **[DEFECT·medium]** `memory.note.capture :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:255`
  - Declared 'owner_human'; the gate only requires that the confirming id equals the PROPOSING id (proposal-gate.ts:1413) — never that it is the workspace's registered operator. The operator check exists but is applied only to non-human principals (proposal-gate.ts:1423-1431).
  - *scenario:* A human principal with an arbitrary usr_ id that is not (and never was) the workspace's registered seat operator proposes and self-confirms. The gate returns confirmed_executed and the append-only receipt permanently records an 'owner_human' confirmation by a non-owner. Reachable whenever CONTINUUM_OPERATOR_USER_ID drifts from the bound seat, or when any non-API caller drives the gate directly.
  - *fix:* In #preflight, apply the existing #registeredOperator check to human principals too: when capability.requiredApprover === 'owner_human', require confirmation.confirmedBy === #registeredOperator(workspaceId) (failing closed when no seat is bound), instead of only comparing it to the caller-supplied principalId.
- **[DEFECT·medium]** `memory.review.approve :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:95`
  - Same root as memory.note.capture: 'owner_human' is discharged by any human principal that confirms its own proposal (proposal-gate.ts:1413); owner identity is pinned only in the entry points.
  - *scenario:* A caller supplying a non-operator usr_ id approves a candidate memory into authoritative Active state; the receipt records an owner confirmation that the owner never made.
- **[DEFECT·medium]** `memory.review.reject :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:121`
  - 'owner_human' unbound to the registered operator for human principals (proposal-gate.ts:1413).
  - *scenario:* A non-operator human principal drives a candidate to the rejected terminal state under a receipt attesting owner approval.
- **[DEFECT·medium]** `conflict.resolve :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:143`
  - 'owner_human' unbound to the registered operator for human principals (proposal-gate.ts:1413).
  - *scenario:* A non-operator human adjudicates a conflict set (KEEP/SUPERSEDE/MERGE/SPLIT) with a receipt attesting owner adjudication.
- **[DEFECT·low]** `source.capture :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:164`
  - dispatch: 'dedicated-flow'. grep -rn "source.capture" over packages/apps/scripts (excluding dist) returns only capabilities.ts — no code reads this field for this capability at all. The real consent lives in scripts/live-minds.ts spendGate()/egress approval, an unrelated mechanism.
  - *scenario:* A second caller of CaptureToMemoryController.capture() (capture-controller.ts:307 performs no approver check whatsoever) spends Cognition and egresses source text with no owner approval; nothing in the registry-driven path notices.
- **[DEFECT·low]** `recall.answer :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:199`
  - dispatch: 'dedicated-flow'; the capability ID appears nowhere outside the registry, so the declared approver is read by no code.
  - *scenario:* GroundedRecallController.answerGrounded takes no principal argument at all; any caller triggers a paid egress of memory projections with no approver enforcement derived from this declaration.
- **[DEFECT·medium]** `simulation.promote :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:282`
  - 'owner_human' unbound to the registered operator for human principals (proposal-gate.ts:1413).
  - *scenario:* A non-operator human promotes a simulation concept into a pending_review candidate under a receipt attesting owner approval.
- **[DEFECT·medium]** `colophon.project.create :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:355`
  - 'owner_human' unbound to the registered operator for human principals. compileColophonMutation (proposal-gate.ts:1136) checks only principal.kind === 'human' and workspace match.
  - *scenario:* A non-operator human principal creates a lineage project; the append-only lineage event and receipt attest creator approval by someone who is not the registered creator.
- **[DEFECT·medium]** `colophon.capsule.disclose :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:379`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* An irreversible disclosure receipt is recorded under a non-owner human identity.
- **[DEFECT·medium]** `colophon.contribution.record :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:405`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* An observed contribution is attested by a non-owner identity in the append-only lineage log.
- **[DEFECT·medium]** `colophon.project.approve :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:429`
  - 'owner_human' unbound to the registered operator; the summary explicitly promises 'Mind 不能替代批准' but the gate only checks kind, not identity.
  - *scenario:* Final-artifact approval is recorded against a human id that is not the workspace creator.
- **[DEFECT·medium]** `colophon.project.dispute :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:448`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* A lineage dispute is opened under a non-owner identity and cannot be rewritten (append-only).
- **[DEFECT·medium]** `colophon.project.publish :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:468`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* A publication observation is attributed to an identity that is not the registered creator.
- **[DEFECT·medium]** `colophon.boundary.change :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:488`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* A non-owner pauses future handoffs and opens a boundary review on the owner's project.
- **[DEFECT·medium]** `colophon.boundary.resolve :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:510`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* A non-owner resolves a boundary review and restores the pre-pause state.
- **[DEFECT·medium]** `colophon.recall.reconcile :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:530`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413 / 1136).
  - *scenario:* A reconciliation record attributed to the owner is filed by a different human identity.
- **[DEFECT·medium]** `colophon.seal.import :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:550`
  - 'owner_human' unbound to the registered operator; compileColophonSealImport (proposal-gate.ts:1176) checks kind and workspace only.
  - *scenario:* A Seal verification record is imported under a non-owner identity.
- **[DEFECT·high]** `agency.declare :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:578`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413). This capability writes the intents, constraints, decisions and DELEGATION GRANTS that govern all later policy.
  - *scenario:* A human principal that is not the registered operator declares a DelegationGrant admitting a mind/service principal to local_effect or memory_authority; policy.ts:154 then honours that grant, so an unbound identity widens the authority boundary under a receipt that reads as an owner decision.
- **[DEFECT·high]** `action.request :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:628`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413); this is the authorization step that beginActionAttempt later cites as proof a real effect was authorized (store.ts:7770-7785).
  - *scenario:* A non-operator human authorizes a real-world action; store.ts:7770 verifies only that SOME successful action.request receipt exists, so the effect proceeds with an authorization the owner never gave.
- **[DEFECT·medium]** `action.reconcile :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:654`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413).
  - *scenario:* A non-operator human settles an unresolved real action, releasing its effectKey under a receipt attesting owner reconciliation.
- **[DEFECT·high]** `action.compensate :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:682`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413); this capability undoes a verified real-world effect.
  - *scenario:* A non-operator human triggers compensation of a verified effect; the receipt records owner-authorized undo.
- **[DEFECT·high]** `export.continuity.brief :: requiredApprover` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:715`
  - 'owner_human' unbound to the registered operator (proposal-gate.ts:1413); this capability writes the owner's continuity brief to the local filesystem.
  - *scenario:* A non-operator human identity authorizes and executes a real filesystem export of workspace contents under a receipt attesting owner approval.
- **[DEFECT·high]** `colophon.project.create :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:359`
  - The gate's renderer returns the caller-supplied input field record['presentation'] verbatim (proposal-gate.ts:3154-3164) instead of re-rendering from authority, contradicting the doc comment at proposal-gate.ts:3047-3051 ('execution always re-renders from current authority so a fabricated CompiledProposal cannot bless a hash'). ColophonMutationPlanSchema (colophon-controller.ts:71-115) only checks presentation vs presentationSha256 — never that the presentation describes plan.events.
  - *scenario:* A caller builds a schema-valid ColophonMutationPlan whose events are legitimate but whose presentation text is fabricated, hashes it, confirms it, and the gate returns confirmed_executed. The append-only receipt then attests, permanently and unfalsifiably, to a screen the human never saw — which is the exact accountability property this obligation exists to provide.
  - *fix:* Give each Colophon capability a controller-side renderer that re-derives the presentation from plan.events plus the current project projection at execute time (as the other 10 capabilities already do), and drop the free-form presentation field from the wire plan — or, minimally, recompute it in #confirmationPresentation and compare it to plan.presentation before accepting the hash.
- **[DEFECT·high]** `colophon.capsule.disclose :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:383`
  - Same renderer branch (proposal-gate.ts:3149-3164): the reference presentation is echoed from the caller's input, not re-rendered from authority.
  - *scenario:* The disclosure receipt for an irreversible capsule handoff attests to a presentation the caller wrote, so the record of 'what the owner approved sending' is caller-controlled.
- **[DEFECT·high]** `colophon.contribution.record :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:409`
  - Same renderer branch (proposal-gate.ts:3149-3164); additionally this capability carries external_untrusted taint, so the presentation is exactly what should be authority-rendered.
  - *scenario:* An observed contribution derived from pasted Mind output is committed with a receipt attesting a presentation that need not describe the recorded output.
- **[DEFECT·high]** `colophon.project.approve :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:433`
  - Same renderer branch (proposal-gate.ts:3149-3164).
  - *scenario:* The creator's approval of a final artifact is receipted against a caller-authored screen rather than the artifact actually selected.
- **[DEFECT·high]** `colophon.project.dispute :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:452`
  - Same renderer branch (proposal-gate.ts:3149-3164).
  - *scenario:* A dispute is receipted against a fabricated description of what was disputed.
- **[DEFECT·high]** `colophon.project.publish :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:472`
  - Same renderer branch (proposal-gate.ts:3149-3164).
  - *scenario:* A publication observation is receipted against a screen that need not name the artifact actually recorded as published.
- **[DEFECT·high]** `colophon.boundary.change :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:492`
  - Same renderer branch (proposal-gate.ts:3149-3164).
  - *scenario:* A three-event boundary batch that pauses future handoffs is receipted against a caller-authored description of the boundary change.
- **[DEFECT·high]** `colophon.boundary.resolve :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:514`
  - Same renderer branch (proposal-gate.ts:3149-3164).
  - *scenario:* Boundary-review resolution is receipted against a screen that need not describe the state being restored.
- **[DEFECT·high]** `colophon.recall.reconcile :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:534`
  - Same renderer branch (proposal-gate.ts:3149-3164); this capability also carries external_untrusted taint.
  - *scenario:* A conservative classification of a Mind's self-report is receipted against a caller-authored screen.
- **[DEFECT·high]** `colophon.seal.import :: obligations.requireRenderedContextHash` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:554`
  - Same pattern in the Seal dispatch: proposal-gate.ts:2560-2564 compares confirmation.renderedContextSha256 to plan.presentationSha256, i.e. the caller's own field, under a message claiming 'the exact server-rendered verification report'.
  - *scenario:* A Seal verification bundle is imported with a receipt attesting a verification report the owner never saw; because the record is append-only and non-authoritative-by-design, the misattestation is undetectable afterwards.
- **[DEFECT·medium]** `attention.emit :: obligations.notifyOwner` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:311`
  - Declares notifyOwner: true and is gate-dispatched, so it passes the guard test at behavioral-ci.test.ts:517 — but the sole discharge path (attention-rules.ts:174-206) filters out every capability whose effectDomain is 'attention' via notifiableCapability (attention-rules.ts:25-28). The obligation therefore cannot fire for any input, ever.
  - *scenario:* Every successful attention.emit writes a gate receipt carrying obligations.notifyOwner === true, and the effect-notice rule derives zero cards from it. The registry, GET /api/capabilities and docs/CAPABILITIES.md all state that an emission notifies the owner; nothing does.
  - *fix:* Either set notifyOwner: false on attention.emit (the emission IS the notice, which is what the exclusion encodes), or tighten behavioral-ci.test.ts:517 to assert notifiableCapability(capability.capabilityId) rather than dispatch === 'gate' so the contradiction fails CI.
- **[DEFECT·medium]** `export.continuity.brief :: obligations.notifyOwner` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:721`
  - The obligation is discharged only through attention.emit, whose own declared cap is 7/day (capabilities.ts:311, attention-desk.ts:34) shared across ALL attention rules, while this capability declares rateLimitPerDay: 24. Over-cap notices are counted as skippedByEmissionCap (attention-desk.ts:186-189) with no durable record, and the source receipt leaves the 3-day NOTIFY_WINDOW_MS (attention-rules.ts:18) permanently.
  - *scenario:* 12 confirmed exports in one day owe 12 owner notices; 7 are emitted and 5 are silently deferred. Later sweeps the same day emit none (budget spent). Four days later the receipts fall outside NOTIFY_WINDOW_MS, so the 5 notices can never be produced — the owner is never told about 5 real filesystem writes, and no failure is recorded anywhere.
  - *fix:* Give notifyOwner a discharge path that is not budget-competing: either exempt effect_notice cards from ATTENTION_PUSH_BUDGET (they are accountability records, not scheduling suggestions), or persist an undelivered-notice queue so a deferred notice survives NOTIFY_WINDOW_MS and is provably delivered rather than silently dropped.
- **[DEFECT·medium]** `action.compensate :: obligations.notifyOwner` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:688`
  - Same mechanism as export.continuity.brief: declares rateLimitPerDay 24 + notifyOwner true, but the only discharge path is capped at 7/day shared across all rules and expires after 3 days.
  - *scenario:* More than 7 compensations of verified real effects in a day (allowed by the capability's own 24/day cap) leave the excess notices undelivered and, after 3 days, undeliverable — so the owner is never told that a real effect was undone.
- **[DEFECT·low]** `source.capture :: obligations.decisionTtlMs` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:177`
  - decisionTtlMs is executed only via policy.ts:174-176 (expiresAt) and proposal-gate.ts:1375 (void_expired). A dedicated-flow capability never produces a PolicyDecision, so the declared 15-minute TTL binds nothing.
  - *scenario:* A capture consent prepared long before execution is not time-bounded by anything derived from this declaration; the CLI's own egress approval expiry (scripts/live-minds.ts:329, +10 min) is a separate, hand-written constant that could drift from the registry without any check noticing.
- **[DEFECT·low]** `recall.answer :: obligations.decisionTtlMs` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:212`
  - Same: no PolicyDecision is ever produced for a dedicated-flow capability, so the declared TTL is never computed or checked.
  - *scenario:* The grounded-recall consent window is governed by CLI constants, not by this declaration; the two can diverge silently.
- **[DEFECT·high]** `recall.answer :: taintCap` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:202`
  - Declares taintSensitive: true, taintCap: 'SIMULATION_ONLY' on an external_egress / irreversible capability. taintCap is applied only at policy.ts:135-144, which never runs for a dedicated-flow capability. GroundedRecallController contains ZERO references to taint or provenance (grep for taint|provenance|external_untrusted in grounded-recall.ts returns nothing); evidence is selected purely by status === 'active' and scope (grounded-recall.ts:355, 405).
  - *scenario:* A memory whose provenance label is external_untrusted (e.g. captured from an untrusted source and then approved by the owner) becomes 'active', is selected into the grounded-recall context, and is egressed to the paid Mind with no SIMULATION_ONLY ceiling applied — the exact prompt-injection containment the declaration promises never executes.
  - *fix:* Either route recall.answer through the gate so policy.ts applies the declared taintCap, or have GroundedRecallController read the registry entry and refuse/degrade when combineTaint over the selected evidence is external_untrusted — and add a test that a taintSensitive capability with no policy path fails CI.
- **[DEFECT·medium]** `source.capture :: taintCap` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:167`
  - Declares taintSensitive: true / taintCap CONFIRM_REQUIRED, but policy.ts:135-144 never runs for this capability and CaptureToMemoryController has no taint or provenance reference.
  - *scenario:* Capture of untrusted source material is never capped by the declared ceiling; the only guard is the CLI's --consent-cognition-spend flag, which is not derived from this field.
- **[DEFECT·high]** `source.capture :: prerequisiteState` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:182`
  - Declares three preconditions — double consent, no unacknowledged dangling STARTED, daily cap headroom. All three are asserted only in scripts/live-minds.ts via spendGate() -> runLivePreflight (live-gates.ts:125-160), hand-repeated at 5 call sites (lines 317, 387, 499, 581, 1099). CaptureToMemoryController.capture() (capture-controller.ts:307-357) asserts none of them. The declared '每日上限' is CONTINUUM_MAX_LIVE_CALLS_PER_DAY, a second cap surface unrelated to obligations.rateLimitPerDay (which is null here).
  - *scenario:* Any caller that constructs CaptureToMemoryController with a live MindsBackedCaptureExtractor and calls capture() — a new CLI subcommand, a future API route, a test harness pointed at live config — spends real Cognition with unacknowledged dangling STARTED interactions (re-spending on every retry, LIMITATIONS 12) and past the daily cap, because the preflight is a caller convention rather than a controller precondition.
  - *fix:* Move runLivePreflight into CaptureToMemoryController.capture()/GroundedRecallController.answerGrounded() (or into a spending-extractor wrapper that cannot be constructed without it), so the precondition travels with the capability rather than with each caller.
- **[DEFECT·medium]** `agency.repair.propose :: prerequisiteState` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:611`
  - Declares '被纠正对象存在于同一 Workspace'. That is asserted only in AgencyDeskController.#assertCorrectedRefExists (agency-desk.ts:381, 440). ProposalGate.compileAgencyDeclaration (proposal-gate.ts:919-951) routes any record whose protocol is continuum.repair-proposal.v1 to this capability and never checks correctedRef. The API's POST /agency/declare (server.ts:2016-2031) accepts a caller-supplied AgencyRecord union member and reaches exactly that path.
  - *scenario:* POST /agency/declare with a hand-built repair-proposal record naming a nonexistent memory yields verdict ALLOW (requiredApprover 'none' + reversible, so no human confirmation is even required) and persists a repair proposal about a ghost object into the append-only agency log — where attention.repair-open then surfaces it to the owner as real work.
  - *fix:* Call the existence assertion inside compileAgencyDeclaration when the record protocol is continuum.repair-proposal.v1 (or reject that protocol on the generic /agency/declare route and require /agency/repair), so the declared precondition holds for every caller.
- **[DEFECT·medium]** `source.capture :: failureRecovery` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:190`
  - Declares '崩溃留下 STARTED，须操作者逐条确认后重试'. The per-item operator acknowledgement is implemented only in live-gates.ts:131-142 (acknowledgedInteractionIds), invoked only from scripts/live-minds.ts. Nothing in the capture path enforces it.
  - *scenario:* After a crash leaves a STARTED audit, a caller that does not go through spendGate retries the capture immediately, re-spending Cognition on an interaction the platform may already have billed — the recovery discipline the manifest promises is a CLI convention only.
- **[RISKY·low]** `source.capture :: allowedPrincipals` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:165`
  - Declares ['human'] but the field is enforced only at policy.ts:234, which never runs for a dedicated-flow capability. Today the sole caller is the CLI, which always uses the human operator, so no bypass exists in the shipped tree.
  - *scenario:* If a mind- or service-driven route is ever wired to CaptureToMemoryController.capture(), nothing derived from this declaration would refuse it — capture() takes an authorId string, not a PrincipalBinding.
- **[RISKY·low]** `recall.answer :: allowedPrincipals` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:200`
  - Declares ['human']; policy.ts:234 never runs for this capability and GroundedRecallController.answerGrounded accepts no principal argument at all (grounded-recall.ts:56-70 input schema has workspaceId/requestId/question/scopePath only).
  - *scenario:* Any future non-human caller of answerGrounded egresses memory projections with no principal check derived from this declaration.
- **[RISKY·medium]** `recall.answer :: prerequisiteState` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:217`
  - Declares '双同意且出站清单哈希被当轮批准'. The egress-manifest consent is built in live-gates.ts (EgressManifest) and applied only by scripts/live-minds.ts. The controller itself asserts only store integrity (grounded-recall.ts:171-179) and requestId replay (line 183). The abstention-on-empty-projection half IS enforced in the controller (line 198-206), so the declaration is partly executed.
  - *scenario:* A second caller of answerGrounded egresses the assembled context with no approved manifest hash for that round; the abstention and byte-budget guards still fire, but the double-consent promise does not.
- **[RISKY·low]** `simulation.continue :: prerequisiteState` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:238`
  - Two of three preconditions are gate-enforced (workspace existence; creative-slice CAS via #sliceForContinuation, proposal-gate.ts:3205). The third — 'provider=mind 时需 CLI 双同意' — is by construction a caller-side condition, asserted only in scripts/live-minds.ts:581 spendGate(); the API wires StubContinuationProvider (server.ts:634-638) and cannot reach the mind provider.
  - *scenario:* A caller that constructs ContinueWorkController with a live mind provider and skips spendGate spends Cognition without the declared double consent; the gate cannot tell, because provider choice is a constructor argument, not a policy input.
- **[RISKY·low]** `action.reconcile :: prerequisiteState` — `/Users/r/Documents/ChatGPT/香港黑马/packages/controller/src/capabilities.ts:663`
  - Manifest/enforcement drift in the permissive direction. The declaration says the action must be in completion_unknown or started; compileActionReconciliation (proposal-gate.ts:1048-1056) also admits compensation_started, with a comment explaining why. GET /api/capabilities serves the declaration verbatim as a contract (server.ts:850), so the published contract understates what the gate accepts.
  - *scenario:* An operator or Mind seat reading the manifest concludes an interrupted compensation cannot be reconciled and takes a different, riskier recovery route; or a reviewer auditing against the manifest misses that compensation_started is a reachable reconciliation entry state.
  - *fix:* Add compensation_started to the prerequisiteState prose (docs are regenerated from the registry by scripts/generate-capability-docs.ts, so the fix is one line).

---

## Derived layers that can silently diverge from their source

**Population 43** — safe 21, risky 4, defect 18, unknown 0

**How the population was enumerated**

```
Population = every artifact whose bytes are mechanically produced from, or pinned to, another artifact — in the repo tree AND in the installed host footprint. Enumerated by 7 reproducible queries, all run from /Users/r/Documents/ChatGPT/香港黑马: (1) `find apps packages -type d -name dist -not -path "*/node_modules/*"` -> 16 dist trees = 15 tsc outputs + apps/desktop/dist; (2) `find apps packages -path "*/dist/*" -type f | grep -vE '\.(js|js\.map|d\.ts|d\.ts\.map)$'` -> 6 files inside dist that the compiler-artifact gate skips (vs 464 it sees), grouped into 4 members; (3) installed host copies read out of scripts/install-secret-broker.ts (installRoot/binRoot/clientRoot/launchAgent/compatibilityCli/legacySafeWrapper/installedState/installedBuildManifest) + scripts/build-desktop-app.ts `--install` target -> 7; (4) `grep -rln GENERATED --include='*.md' .` plus the two hand-maintained tree maps named in scripts/verify-project-structure.ts criticalProjectPaths -> 5 projected documents; (5) `grep -rEl '[0-9a-f]{64}' --include='*.md' --include='*.ts' --include='*.json' . --exclude-dir=node_modules --exclude-dir=dist` -> 8 frozen-digest replica sites; (6) `pnpm-lock.yaml` + `node_modules` (2); (7) registry duplication into the UI: 13 CAPABILITY_REGISTRY ids literally present in apps/web/index.html (1 member), and the live journal-anchor/DB pair (1). Totals: 15+4+7+5+8+2+2 = 43. Gate status for each member decided by reading the exact step list in scripts/check.ts:137-160 and by EXECUTING
```

**Systemic conclusion**

The class is NOT structurally closed. It is closed exactly where the source is TypeScript inside a workspace package and nowhere else. `pnpm check` runs 8 steps; only two of them can fail on derived-layer drift: verifyCompilerArtifacts (which by construction only visits directories containing tsconfig.build.json, scripts/check.ts:77, and only files ending .js/.js.map/.d.ts/.d.ts.map, scripts/check.ts:104) and generate-capability-docs.ts --check. That covers 464 of the 470 files inside dist trees, plus one document. Everything else in the class — the desktop bundle, both native Swift binaries, the install manifest, the entire installed host footprint, docs/STATUS.md, FILE_REGISTRY.md, PROJECT_STRUCTURE.md, four frozen-digest replica sites, the two external backup/archive bundles, the lockfile, node_modules, and the 13 capability ids hardcoded in the web UI — has no comparison step wired into check.ts at all. Two divergence checkers already exist and are simply not called by the gate: scripts/verify-secret-broker.ts and `pnpm journal-anchor:verify`. The seed defects were not four accidents; they are four samples from an 18-member uncovered set, and two of the 18 are diverged RIGHT NOW under a green 747-test gate: the launchd broker running as PID 767 is the Aug-9 build (missing 10 error codes present in today's source, including BROKER_RESPONSE_TOO_LARGE, SERVER_BUSY, CLIENT_REQUEST_TIMEOUT, TRUNCATED_REQUEST), and docs/STATUS.md still projects commit 5d54723 "(dirty working tree)" when HEAD is dcbbc3b and the tree is clean. The structural fix is one gate step, not eighteen patches: a manifest of (derived artifact -> deriving command -> expected digest) that check.ts re-derives and compares, covering non-.js artifacts and $HOME-installed copies, with `verify-secret-broker` and a desktop-bundle/template comparator wired into validationChecks. Note prior disclosure: docs/LIMITATIONS.md #16 already discloses the lockfile/node_modules gap and #88 discloses that host-level secret-broker:verify was not run — those two are honest pre-existing admissions, not novel findings; the realized 2-day divergence of the running broker binary and the absence of any gate are new.

### Non-SAFE members (22)

- **[RISKY·medium]** `apps/secret-broker/dist/native/continuum-secret-broker (Swift)` — `apps/secret-broker/dist/native/continuum-secret-broker:1`
  - No comparison gate — verifyCompilerArtifacts skips it (compilerOutputStem returns null, check.ts:104) — but scripts/build-secret-broker.ts unconditionally recompiles+codesigns+self-tests it inside `pnpm run build`, so repo-side drift cannot survive a green check. The gate can never REPORT staleness, which is how the installed copy drifted unnoticed.
  - *scenario:* An operator who runs `pnpm secret-broker:install` without a preceding build ships whatever bytes happen to be in dist/native; nothing prints a warning because nothing compares.
  - *fix:* Have check.ts verify apps/secret-broker/dist/install-manifest.json artifact hashes against the files on disk, so drift is reported and not merely overwritten.
- **[RISKY·medium]** `apps/secret-broker/dist/native/continuum-keychain-acl (Swift)` — `apps/secret-broker/dist/native/continuum-keychain-acl:1`
  - Identical to the broker binary: invisible to the compiler-artifact gate, regenerated by build-secret-broker.ts on every check.
  - *fix:* Same manifest re-verification step.
- **[RISKY·medium]** `apps/secret-broker/dist/install-manifest.json` — `apps/secret-broker/dist/install-manifest.json:1`
  - Rewritten by build-secret-broker.ts every build, but never read back by any gate; it is the ONLY record binding source hashes to artifact hashes and nothing verifies it.
  - *scenario:* A manifest that disagrees with dist/ is the exact evidence needed to detect a stale install; it is produced and then never consulted by the gate.
  - *fix:* Add a check.ts step that re-hashes inputs+artifacts and diffs against the manifest.
- **[RISKY·medium]** `live journal anchor vs data/live/continuum.sqlite` — `data/live/continuum.sqlite:1`
  - `pnpm journal-anchor:verify` exists but is NOT in check.ts; scripts/operational-smoke.ts only verifies a scratch pair (line 486). Mitigation: packages/storage-sqlite/src/store.ts enforces journal_anchor_bindings at open time and refuses writes without a binding, so divergence fails closed at runtime rather than at gate time.
  - *fix:* Wire a read-only `journal-anchor:verify` of the live pair into check.ts, or state explicitly that gate-time verification is intentionally out of scope because runtime enforcement covers it.
- **[DEFECT·high]** `apps/desktop/dist/Continuum.app (shipped launcher bundle)` — `apps/desktop/dist/Continuum.app/Contents/MacOS/Continuum:1`
  - apps/desktop has no package.json and no tsconfig.build.json, so `pnpm -r build` never builds it and verifyCompilerArtifacts skips the whole directory at check.ts:77. No step in check.ts:137-160 reads apps/desktop/dist.
  - *scenario:* Edit apps/desktop/launcher-template.zsh (e.g. add a readiness guard or fix the API-startup env allow-list) and commit. `pnpm check` is green, 747 tests pass, docs regenerate — and the bundle the user double-clicks is still the previous template. tests/desktop-launcher.test.ts exercises 20 builder behaviours but every one of them builds into a fresh .agent-tmp outDir; the shipped bundle is never an input to any test.
  - *fix:* Add a check.ts step that recomputes template.split('__CONTINUUM_PROJECT_ROOT__').join(shellSingleQuote(projectRoot)) and fails unless it equals apps/desktop/dist/Continuum.app/Contents/MacOS/Continuum (12 lines; see desktop-drift-probe.ts).
- **[DEFECT·high]** `~/Desktop/Continuum.app (installed launcher)` — `scripts/build-desktop-app.ts:468`
  - Written only by `pnpm desktop:install`; lives outside the repo; referenced by no test, no script and no check.ts step. This is the seed '4 days stale' defect — re-installed today, but the gate that let it go stale is unchanged.
  - *scenario:* Same template edit as above; the repo bundle and the installed bundle are two independent stale copies, and only a human remembering to re-run `pnpm desktop:install` closes the gap.
  - *fix:* Extend the desktop comparator to the install target when it exists, reporting ABSENT vs STALE vs CURRENT (never failing merely because the app is not installed).
- **[DEFECT·critical]** `~/Library/Application Support/ContinuumSecretBroker/bin/continuum-secret-broker (RUNNING, launchd PID 767)` — `scripts/verify-secret-broker.ts:11`
  - CURRENTLY DIVERGED AND LIVE. verify-secret-broker.ts only checks the installed tree against its own install-state.json — it never compares against apps/secret-broker/dist — and it is not in check.ts at all (`grep -n 'verify-secret-broker' scripts/check.ts` -> no match).
  - *scenario:* The MCP keychain broker serving this machine right now is the Aug-9 build. It lacks the response-size cap, the server-busy backpressure, the client request timeout, the truncated-request rejection and the socket-hijack guards that exist in today's source, and it does not even implement --self-test. `pnpm check` reports PASS/747 while this is true. docs/LIMITATIONS.md #88 disclosed the risk for an earlier round; the realized divergence and the absence of a gate are not disclosed anywhere.
  - *fix:* Add a read-only host-install freshness step (no keychain, no socket, no probes) to check.ts that compares sha256 of the installed bin/ and client/ files against apps/secret-broker/dist/install-manifest.json artifacts, reporting NOT_INSTALLED / STALE / CURRENT.
- **[DEFECT·high]** `~/Library/Application Support/ContinuumSecretBroker/bin/continuum-keychain-acl` — `scripts/verify-secret-broker.ts:12`
  - CURRENTLY DIVERGED. Same absent gate as the broker binary.
  - *scenario:* The tool that provisions Keychain ACLs — the component that decides which binary is trusted to read the API key — is 2 days behind the reviewed source with nothing reporting it.
  - *fix:* Same install-manifest comparison step.
- **[DEFECT·critical]** `~/Library/Application Support/ContinuumSecretBroker/client/{channel,cli,mcp-server}.js` — `scripts/verify-secret-broker.ts:13`
  - CURRENTLY DIVERGED, and the divergence is semantic, not just a rebuild artifact.
  - *scenario:* Every one of the missing constructs is a resource-exhaustion bound. The installed MCP server that this very session's continuum_keychain_api tools talk to parses unbounded stdio lines and accepts unbounded limit values. No gate says so.
  - *fix:* Same install-manifest comparison step; treat client/ and bin/ identically.
- **[DEFECT·medium]** `~/Library/LaunchAgents/com.continuum.secret-broker.plist` — `apps/secret-broker/launchd/com.continuum.secret-broker.plist.template:1`
  - Rendered from the repo template by the installer; nothing compares them. The template's hash is recorded in install-manifest.json inputs, but that manifest is never read back.
  - *scenario:* A change to Umask, ThrottleInterval or StandardErrorPath in the template silently does not reach the running LaunchAgent.
  - *fix:* Include the rendered plist in the install-manifest comparison.
- **[DEFECT·medium]** `~/.local/bin/continuum-minds and ~/.local/bin/with-minds-keychain` — `scripts/install-secret-broker.ts:52`
  - Generated shell entry points; verify-secret-broker.ts checks them only for unsafe substrings, never for currency against the generator, and it is not in check.ts.
  - *scenario:* The wrapper's allow-list of read-only subcommands is a security boundary living in a generated file that nothing keeps in sync with scripts/install-secret-broker.ts.
  - *fix:* Include both wrappers in the install-manifest comparison.
- **[DEFECT·high]** `installed build-manifest.json / install-state.json` — `scripts/verify-secret-broker.ts:30`
  - These two files ARE the installer's freshness evidence, and they do not exist on this machine — so even the one checker that could notice would report INSTALL_STATE_UNAVAILABLE, and nothing runs it.
  - *scenario:* verify-secret-broker.ts's entire installed-file digest loop is gated behind reading install-state.json; with the file absent the check degrades to a single problem string that no gate ever prints.
  - *fix:* Make the freshness step treat a missing install-state.json as STALE/UNKNOWN-and-report, never as silence.
- **[DEFECT·high]** `docs/STATUS.md (projection of a live `pnpm check` run)` — `docs/STATUS.md:4`
  - CURRENTLY DIVERGED. scripts/generate-status.ts has no `--check` mode (unlike its sibling generate-capability-docs.ts) — it only writes, at line 90 — and no step in check.ts reads docs/STATUS.md.
  - *scenario:* STATUS.md is the file a reviewer reads to learn whether the gate is green and at which commit. It currently asserts a commit that is one behind and a dirty tree that is clean. This is a REPEAT: docs/LIMITATIONS.md #68 already recorded STATUS.md being left on a previous projection, and #69 said the number would be superseded by regeneration — the same condition has recurred because nothing enforces it.
  - *fix:* Give generate-status.ts a `--check-metadata` mode that re-reads git HEAD/dirtiness and fails if the committed STATUS.md disagrees, and wire it into check.ts. (It cannot re-run the gate recursively, but the git line and the counts parsed from the current run are both checkable.)
- **[DEFECT·medium]** `FILE_REGISTRY.md (registry of every non-generated file)` — `FILE_REGISTRY.md:9`
  - CURRENTLY DIVERGED. scripts/verify-project-structure.ts:155 reads FILE_REGISTRY.md only to extract `current_pre_mutation_backup` and compare it with BACKUP_MANIFEST.md; it never checks that the registry covers the tree, even though it already has the authoritative inventory in hand (git ls-files, line 78).
  - *scenario:* 28% of tracked files are registered nowhere, so the registry cannot answer 'who calls this / may I edit this / is this generated' for a quarter of the repo — while a gate that reads the file for one unrelated field reports 'passed'.
  - *fix:* In verify-project-structure.ts, diff gitFormalInventory() against the paths named in FILE_REGISTRY.md and fail on unregistered non-generated files; the inventory is already computed three lines above.
- **[DEFECT·low]** `PROJECT_STRUCTURE.md (directory/component map)` — `PROJECT_STRUCTURE.md:1`
  - Listed in criticalProjectPaths (existence only). No gate compares its content to the tree.
  - *scenario:* A new top-level component can be added with no entry in the map and nothing notices, which is how directory maps rot.
  - *fix:* Assert that every first- and second-level tracked directory appears in PROJECT_STRUCTURE.md, or state explicitly which directory patterns are covered generically.
- **[DEFECT·medium]** `conformance_corpus_digest replicated into review docs` — `docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md:10`
  - The digest sha256:59d03f25… appears at CRYPTO_REVIEW_PACKET.md:10, :29, :150 and ASSURANCE_PROFILE_V0_2.md:125, but no test asserts any of those copies equals LOCAL_CONFORMANCE_CORPUS_DIGEST. tests/colophon-seal-spec.test.ts asserts only frozen_v0_1_sha256 and assurance_v0_2_sha256.
  - *scenario:* Adding a normative vector changes the corpus digest; the corpus test forces assurance.ts to be updated, but the four document copies keep advertising the old corpus to an external reviewer, and PROFILE_HISTORY.md's own rule ('任何规范性改变都要…更新 corpus digest') is unenforced.
  - *fix:* In tests/colophon-seal-spec.test.ts, import LOCAL_CONFORMANCE_CORPUS_DIGEST and assert each document contains exactly that string.
- **[DEFECT·low]** `docs/colophon-seal/PROFILE_HISTORY.md spec SHA-256 replica` — `docs/colophon-seal/PROFILE_HISTORY.md:6`
  - A fourth copy of the spec byte-freeze digest d40525a3… with no assertion; the spec test checks the spec file and the crypto packet only.
  - *scenario:* An edit to PROFILE_HISTORY.md that mistypes or stales the digest presents a wrong byte-freeze to an external reviewer, under a green gate.
  - *fix:* Add PROFILE_HISTORY.md to the digest assertions already in tests/colophon-seal-spec.test.ts.
- **[DEFECT·high]** `BACKUP_MANIFEST.md hashes vs /Users/r/Backups/Continuum` — `BACKUP_MANIFEST.md:7`
  - verify-project-structure.ts parses this file only to find the latest VERIFIED+RETAIN backup id and compare it to the FILE_REGISTRY pointer (lines 118-140). It never checks that the backup directory exists, let alone that it still hashes to the recorded value.
  - *scenario:* The pre-mutation recovery point that the whole backup policy depends on could be deleted, truncated or bit-rotted and every gate would still print current_pre_mutation_backup: CONTINUUM-FULL-AUDIT-REPAIR-BASELINE-20260810-212011-71b0dc19. A 'VERIFIED' claim that is never re-tested is exactly this class.
  - *fix:* Add a cheap existence+file-count check for the current RETAIN backup to verify-project-structure.ts (full re-hash is too slow for every run; make it a separate `pnpm backup:verify` and reference it from the manifest's verification column with a date).
- **[DEFECT·medium]** `ARCHIVE_MANIFEST.md severance/predecessor archive fingerprints` — `ARCHIVE_MANIFEST.md:54`
  - Two external archive bundles with recorded content fingerprints and file counts; no gate checks existence or fingerprint.
  - *scenario:* The archive is the only in-repo record of where another project's 133MB copy went (the .agent-tmp boundary-gate blind spot found this round). If it is moved or pruned, ARCHIVE_MANIFEST.md keeps asserting a recovery path that no longer resolves.
  - *fix:* Existence + file-count assertion for every RETAIN archive row, in the same optional `backup:verify` entry point.
- **[DEFECT·medium]** `pnpm-lock.yaml vs the 16 package.json manifests` — `pnpm-lock.yaml:12`
  - No gate ever runs `pnpm install` or `--frozen-lockfile`: check.ts's 8 steps are verify-project-structure, verify-repository-boundary, run build, typecheck, test, root tests, capability-docs --check, operational-smoke. There is no .npmrc. verify-project-structure.ts:21 asserts only that the file exists.
  - *scenario:* Add or bump a dependency in any package.json and commit without regenerating the lockfile; build/typecheck/test all pass against the already-installed node_modules, so the divergence ships. Partially disclosed already: docs/LIMITATIONS.md #16 states there is no clean-store install proof.
  - *fix:* Either add a lockfile↔manifest consistency step to check.ts (offline, ~40 lines, no network — see lockfile-drift-probe.ts) or run `pnpm install --frozen-lockfile --offline` as the gate's first step.
- **[DEFECT·medium]** `node_modules vs pnpm-lock.yaml` — `pnpm-lock.yaml:1`
  - Every check step consumes whatever is on disk in node_modules; nothing verifies it was installed from the current lockfile.
  - *scenario:* A stale or hand-patched node_modules makes 747 tests green against code that no clean checkout would produce. Disclosed in LIMITATIONS #16 as an untested scope, not as a gate gap.
  - *fix:* Same as above; a frozen-lockfile offline install at the head of check.ts closes both members at once.
- **[DEFECT·high]** `apps/web/index.html capability ids vs CAPABILITY_REGISTRY` — `apps/web/index.html:3243`
  - 13 of the 26 registry capability ids are hardcoded string literals in the UI. docs/CAPABILITIES.md claims the same registry drives '人类界面的按钮自述（GET /api/capabilities）', but apps/api/test/api.test.ts:206 only asserts the manifest LENGTH matches and spot-checks 4 ids; tests/web-accessibility.test.ts never imports the registry.
  - *scenario:* Rename or retire a capability in packages/controller/src/capabilities.ts: docs/CAPABILITIES.md regenerates (gated), the API manifest updates, every test passes — and the browser button silently posts a capabilityId the gate will reject at runtime. This is the same shape as the renderedContextSha256 finding: one registry, N ungoverned copies.
  - *fix:* Add a root test that scans apps/web/index.html for capability-id-shaped literals and asserts each is a member of CAPABILITY_REGISTRY (12 lines; see web-capability-drift-probe.ts).

---

## Optional parameters that are mandatory for safety (optional option/config fields + env fallbacks in the core public surfaces)

**Population 85** — safe 81, risky 2, defect 2, unknown 0

**How the population was enumerated**

```
Three commands, all run from /Users/r/Documents/ChatGPT/香港黑马 with dist/, /test/ and *.test.ts excluded.
(A) RAW SUPERSET of optional property declarations = 195:
  grep -rnoE "[A-Za-z_][A-Za-z0-9_]*\?:" --include="*.ts" packages apps scripts | grep -v /dist/ | grep -v "\.test\.ts" | grep -v "/test/" | wc -l   -> 195
  (the earlier line-anchored form `^\s*(readonly\s+)?ident\?:` yields only 161 and MISSES single-line inline option bags such as `options: { readonly since?: string } = {}` in store.ts:6972/7163/7969 and `{ params?: ... }` in proposal-gate.ts:1685/1965/2201 — 195 is the correct raw number)
  plus optional METHODS: grep -rnE "^\s*(readonly\s+)?[A-Za-z_][A-Za-z0-9_]*\?\s*\(" ... -> 1 (ActionAdapter.compensate?)
(B) ENV KEY READS = 30:
  grep -rn --include="*.ts" -E "\b(env|environment|processEnv)\s*\[" packages apps scripts | grep -v /dist/ | grep -v "\.test\.ts" | wc -l  -> 30
  Of these, 17 have a fallback (?? default, or an `=== undefined` branch that continues); 13 have none and exit/throw.
(C) IN-SCOPE FILTER applied to (A): keep a declaration iff it is a member of a CALLER-SUPPLIED option/config object of a public entry point in a named core layer (ContinuumSQLiteStore.open + its public method option bags; ContinuumApiOptions; ProposalGate constructor + its public execute/executeAction/reconcileAction/compensateAction option bags + the two internal factory types that carry safety claims; GroundedRecallController / PersonalTrustLensController / AgencyDeskContro
```

**Systemic conclusion**

The class is closed at the LAYER that owns durable state, and open in the PURE FUNCTIONS that layer consults. Every path that can actually damage the owner's data now refuses on omission: the store refuses READ_WRITE when the primary DB carries an anchor binding and journalAnchorPath is absent (probe [B]); allowInMemory/allowSchemaMigration/allowJournalAnchorBootstrap/allowJournalAnchorReplacement all fail closed and — as a side effect I verified — that is what now also makes `inspectOnly?` harmless, since an artifact needing migration is refused before any writable connection (probe: bytes unchanged); ProposalGate fails closed on a missing adapter and on a missing `compensate`; colophon-seal treats a missing trust-boundary id as unknown and REFUSES to count it toward independence, and only its FAIL paths omit trustStore/context-digest; the secret-broker, Bazaar and Minds clients all default to bounded, validated values; worker/API/live-gates env reads either exit(2) or default to a CAP (8 calls/day, floor 1) rather than to "unlimited". 81 of 85 are genuinely safe, and most are safe by construction rather than by accident.
What is NOT structurally closed is the seam the seed defect lived on: `@continuum/agency` exports two pure decision functions whose safety-critical input is optional and whose omission silently returns the PERMISSIVE answer — `resolveDelegation(usesByGrantId?)` grants an exhausted maxUses:1 grant, and `traverseImpact(executedActionIds?)` reports the literal words "No already-executed effects were found downstream of this correction" about an action that did produce a verified effect. Both are exported from packages/agency/src/index.js. Neither is currently reachable through a product surface — proposal-gate.ts:596 and agency-desk.ts:152/382 both supply the argument, and the store re-checks maxUses from `delegation_uses` reservations inside the write transaction — so severity is medium, not critical. But that is exactly the "closed at the instances we happened to touch" state: LIMITATIONS #56 records that this same delegation-use count had THREE implementations and two were on the decision path; the fix unified the CALLERS and left the permissive default in the callee. A new caller, a future desk, or an external consumer of the package re-opens it with no compile error and no test failure. The structural fix is to make the parameter required (or take a three-valued input where "not supplied" is refused, per the unverifiable-is-unknown rule already applied to verify paths in this same repo) — the same move that was made for journalAnchorPath, applied one layer down.
Second-order observation the census surfaced: the SAME option can carry opposite defaults in two processes. `exportRoot` omitted in the API silently enables the external-effect action plane at dirname(databasePath)/exports (probe: `export.continuity.brief` advertised), while `CONTINUUM_EXPORT_ROOT` unset in the worker yields exportRoot=null and NO adapters at all. Nei

### Non-SAFE members (4)

- **[DEFECT·medium]** `DelegationQuery.usesByGrantId` — `packages/agency/src/delegation.ts:47`
  - `const uses = query.usesByGrantId ?? {}` then `uses[grantId] ?? 0` — omitting it makes every grant read as zero uses consumed, so the `maxUses` authorization budget is not enforced and the function returns granted:true instead of nearMiss 'exhausted'. Exported from @continuum/agency's package index.
  - *scenario:* A non-human principal (mind/worker/service) holds a maxUses:1 delegation grant that has already been consumed once. Any caller of resolveDelegation() that does not pass usesByGrantId (a new desk, a preview surface, an external consumer of the published package) receives granted:true and authorizes an unbounded number of further actions under a single-use grant. In-repo this is masked: proposal-gate.ts:596 and agency-desk.ts:152 both supply it and store.ts:7839-7871 re-checks reservations in-tran
  - *fix:* Make usesByGrantId REQUIRED on DelegationQuery. A caller that genuinely has no use ledger must pass an explicit empty record, which makes the assumption visible at the call site and at review. Alternatively accept `usesByGrantId: Readonly<Record<string,number>> | 'unavailable'` and return granted:false with reason 'use ledger unavailable' for 'unavailable' — the same three-valued treatment this re
- **[DEFECT·medium]** `TraversalOptions.executedActionIds` — `packages/agency/src/impact-graph.ts:38`
  - `new Set(options.executedActionIds ?? [])` — omitting it makes every already-executed action assess as 'needs_reassessment' ("has no verified effect") instead of 'already_executed_repair_candidate', and summarizeRepair then asserts the literal all-clear "No already-executed effects were found downstream of this correction." Exported from @continuum/agency's package index.
  - *scenario:* A memory is corrected after a continuity brief built from it was exported to disk. Any caller of traverseImpact() that omits executedActionIds gets a repair recommendation affirmatively telling the owner nothing was executed, while the stale artifact sits on disk — the exact failure the ActionProvenance doc comment in packages/controller/src/action-adapters.ts:69-72 and the commit comment at proposal-gate.ts:1834-1838 were written to prevent. In-repo the only caller (agency-desk.ts:382) supplies
  - *fix:* Make executedActionIds required (an explicit empty array is a caller assertion that nothing executed). Separately, summarizeRepair should not emit the affirmative sentence "No already-executed effects were found" from an ABSENCE of input — it should distinguish 'the executed-action set was supplied and was empty' from 'the executed-action set was not supplied', matching the gated-vs-absent rule th
- **[RISKY·low]** `ContinuumApiOptions.exportRoot` — `apps/api/src/server.ts:532`
  - `options.exportRoot ?? join(dirname(options.databasePath), 'exports')` — omitting it does not disable the action plane, it silently picks a location the operator never chose, inside the protected database directory. apps/api/src/main.ts (the shipped entry) never passes it, so the default is what actually runs.
  - *scenario:* The desktop launcher starts the API with no exportRoot. `export.continuity.brief` is registered and advertised, and confirmed exports write into data/live/exports — the directory backup hashing and the repository-boundary scan treat as protected live data. Path traversal, per-workspace isolation, 0600 mode and the gate's confirmation requirement all still hold, so no stated guarantee breaks; what breaks is that 'the operator did not configure exports' means 'write beside the database' in the API
  - *fix:* Either make exportRoot required on ContinuumApiOptions and have apps/api/src/main.ts read CONTINUUM_EXPORT_ROOT (matching the worker), or keep the default but refuse a default root that resolves inside dirname(databasePath) so exports never land in the protected data directory. Whichever is chosen, the two processes should agree on what 'unset' means.
- **[RISKY·low]** `FinishFactory.persistenceContext` — `packages/controller/src/proposal-gate.ts:447`
  - The default at proposal-gate.ts:1321-1325 is `{actionId: null, effectStatus: 'not_started', recovery: 'retry_after_storage_recovers'}` — i.e. the OPTIMISTIC claim. Any finish() called after a real effect may have landed that forgets to pass the context throws a GatePersistenceUnavailableError telling the operator nothing happened and a retry is safe.
  - *scenario:* An adapter effect has run (or timed out as 'unknown'), then the store append of the settlement receipt fails. If the finish() at that point used the default persistence context, the caller is told effectStatus='not_started' and recovery='retry_after_storage_recovers', and a retry re-runs the effect — the classic double-send this file's own comments (1789-1799, 1836-1842) exist to prevent. Verified NOT presently exploitable: all three post-effect sites (proposal-gate.ts:1863, 2123, 2373) explicit
  - *fix:* Invert the default: make persistenceContext required on FinishFactory, or default it to {effectStatus:'unknown', recovery:'reconcile_action'} and have the pre-effect sites explicitly assert 'not_started'. Optimistic-by-omission is the wrong direction for a claim about whether the world changed.

---

## Duplicated implementations of one canonical rule

**Population 39** — safe 15, risky 18, defect 6, unknown 0

**How the population was enumerated**

```
Frame (reproducible): `cd /Users/r/Documents/ChatGPT/香港黑马 && find . -path ./node_modules -prune -o -path ./.git -prune -o -path ./.agent-tmp -prune -o -name node_modules -prune -o -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.html' -o -name '*.mjs' -o -name '*.js' -o -name '*.sh' -o -name '*.zsh' \) -print | grep -v '/dist/' | grep -v '/test/' | grep -v '\.test\.ts$' | grep -v 'vitest.config' | grep -v '^./tests/' | sort` => 136 implementation files (tests/dist/fixtures excluded on purpose: a rule restated in a test is not a second implementation of it). Over that frame, five queries, scripted in /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/class/duprule/enumerate.mjs (run it from the repo root; read-only). Q1 same UPPER_SNAKE const NAME declared in >=2 files -> 3 (CONTROLLER_SERVICE_ID, VERDICT_SEVERITY, DAY_MS). Q2 same scalar const VALUE declared in >=2 files under any name -> 16 raw (6 kept; 10 dropped as coincidental collisions of unrelated rules, e.g. MINIMUM_SAMPLE=5 vs AGE_DECAY_PER_DAY=5). Q3 identical rule-shaped regex literal (flags normalised, comment lines stripped) in >=2 files -> 11. Q4 semantically-equivalent-but-textually-different rule pairs, clustered by hand from the 76 distinct rule-shaped regex literals the frame contains (full dump: scratchpad/class/duprule/regex-all.txt) -> 9 new. Q5 same-purpose function families found by reading every exported function whose name stem is canonical*/hash*/digest*/escap
```

**Systemic conclusion**

Not structurally closed — closed only where someone looked, and the mechanism that produces the class is still fully intact. Evidence, in order of strength. (1) The repository has no structural defence against this class at all: there is no lint rule, no gate check, and no test that asks "is this rule implemented more than once?" — the 39 members were found by grep, not by anything the project runs. (2) The single best proof is B1/B2: apps/worker/src/main.ts hand-copies two id rules from contracts; the wsp_ copy still agrees and the usr_ copy has already drifted. Same file, same author, same commit-era, one survived and one did not. That is the class's base rate, measured inside one function. (3) The three consolidations from earlier this round each reduced a count without removing the mechanism — C4 shows the presentation-hash rule still has three mechanisms over 13 sites after consolidation; A1/A2 show the four canonical-JSON encoders are still four, and the two that were never audited (the oracle and the hand-typed web copy) are exactly the two missing the depth/node budget. (4) The duplicates are concentrated where they are hardest to typecheck: 5 of the 6 DEFECTs cross a boundary TypeScript does not span — TS vs inline HTML JS (A1, A2, B4, C6), TS vs SQL (C2) — plus TS vs zsh at B3 and TS vs contract-schema at B1. A repository that leans on `pnpm check` for safety is structurally blind to precisely this class, which is why the survivors cluster there. (5) Direction is mostly benign but the honesty cost is not: every DEFECT here is fail-safe (the stricter implementation wins), so nothing in this census is an authorization hole — but four of the six make the system state a false reason (C2 reports "grant exhausted" for a grant with an unconsumed use; B4 and A2 have the desk assert a check it no longer implements; C6 promises to refuse private material it does not recognise). For this project that failure mode matters more than a refusal. Two structural fixes would close most of the population rather than its instances: make @continuum/contracts the only place an id/grammar/ordinal rule may be spelled (kills B1, B2, B6, B9, C1, D7 and prevents recurrence), and stop hand-porting predicates into apps/web/index.html — serve them, as CAPS already is at index.html:1205 (kills A1, A2, B4, C6). A cheap standing check that would have caught 24 of the 39: fail the gate when a rule-shaped regex literal or a policy constant appears in two files without a shared export — the enumeration script in scratchpad/class/duprule/enumerate.mjs is already that check, minus the assertion.

### Non-SAFE members (24)

- **[DEFECT·low]** `A1 canonical JSON encoder (4 implementations)` — `apps/web/index.html:1713`
  - Four encoders for one declared rule — memory-kernel/src/digest.ts:179 canonicalJsonString, colophon-seal/src/encoding.ts:54 canonicalBytes, colophon-seal/src/oracles.ts:21 oracleCanonicalJson, apps/web/index.html:1713 colophonSealCanonicalJson — and they already disagree on the number domain and on ill-formed keys.
  - *scenario:* apps/web/index.html:2678 and :2769 use the web's SEAL-profile encoder to compare a server presentation against the locally built record/params. The server rendered and hashed that presentation with the KERNEL encoder (sha256CanonicalJson, number rule = finite). The moment any presentation field carries a non-integer number or an ill-formed key, the server hashes it happily and the desk throws '{JSON 数字必须是安全整数}' — a Seal-profile error on a governance declaration that has nothing to do with Seal —
  - *fix:* The web comparison should be against the same encoder the server used. Either serve the kernel encoder to the page (it is already dependency-free pure ES2022 — packages/memory-kernel/src/sha256.ts says so explicitly) or have the desk compare server-supplied renderedContextSha256 values instead of re-canonicalising locally.
- **[DEFECT·low]** `A2 plain-JSON traversal budget (depth 256 / 2.1M nodes)` — `packages/memory-kernel/src/digest.ts:29`
  - The depth and node budget exists in exactly one of the three canonical-JSON traversals: digest.ts:29-30 has MAX_PLAIN_JSON_DEPTH/MAX_PLAIN_JSON_NODES; colophon-seal/src/oracles.ts:21 and apps/web/index.html:1713 are unbounded recursive functions.
  - *scenario:* Two consequences. (1) apps/web/index.html:1747 accepts a 300-deep Seal bundle as 'exactly canonical', the owner uploads it, and /colophon/seals/verify refuses it via the kernel budget — the desk's own canonicality check cannot predict the server's answer. At ~3000 deep the desk reports 'Maximum call stack size exceeded' through its catch as 'Seal 文件未载入', i.e. a wrong diagnosis instead of a bounded refusal. (2) oracleCanonicalJson is the conformance oracle whose whole job is to be an independent 
  - *fix:* Give the oracle and the web copy the same declared budget (they can hard-code 256/2_100_000 — an oracle must not import the production constant) and make them refuse, not overflow. A conformance vector at depth 257 would pin all three.
- **[DEFECT·medium]** `B1 usr_ operator identity at a process boundary` — `apps/worker/src/main.ts:101`
  - apps/api/src/main.ts:83 validates CONTINUUM_OPERATOR_USER_ID with the canonical UserIdSchema (contracts/src/primitives.ts:21, strict prefixed UUIDv4); apps/worker/src/main.ts:101 re-implements it as /^usr_[0-9a-f-]{36}$/u, which is materially laxer. Two implementations of one rule, already disagreeing.
  - *scenario:* Set CONTINUUM_OPERATOR_USER_ID=usr_------------------------------------ and start the worker. readConfig passes, so the operator sees none of the refuseConfigured-style startup guidance the API gives for the same variable. The value is then cast (apps/worker/src/main.ts:183, `as PrincipalBinding['principalId']`) into the scanner's operatorPrincipal, and the refusal surfaces later as a raw ZodError on principalId from inside a scan pass. The same file validates wsp_ with the full UUIDv4 shape, so
  - *fix:* apps/worker/src/main.ts should import UserIdSchema and WorkspaceIdSchema from @continuum/contracts and use safeParse, as apps/api/src/main.ts:83,92 already does. That also removes B2.
- **[DEFECT·low]** `B4 export .md filename grammar` — `apps/web/index.html:2752`
  - packages/controller/src/action-adapters.ts:118 enforces /^[a-z0-9][a-z0-9._-]{0,127}\.md$/u; apps/web/index.html:2752 enforces /^[a-z0-9][a-z0-9._-]*\.md$/ — the desk copy has no length bound and no `u` flag. git log -S shows the server bound arrived in commit d45cfa6 and the desk copy was never updated: measurable drift.
  - *scenario:* The owner types a 200-character .md file name into the export form. The desk's pre-check passes, POST /actions/presentation is sent, and the refusal comes back from resolveExportPath deep in the adapter registry (action-adapters.ts:295, reached while computing the effect key) as 'the export file name must be a simple lowercase .md name with no path separators' — a message that does not mention length, for a rule the desk claimed to have already checked. The direction is fail-safe, but the desk i
  - *fix:* Serve the file-name grammar from one place — it is already in the capability manifest path the desk consumes for CAPS (index.html:1205); adding the params grammar there removes the copy rather than re-syncing it.
- **[DEFECT·medium]** `C2 delegation grant use counting (predict vs enforce)` — `packages/storage-sqlite/src/store.ts:7892`
  - Two SQL implementations of 'how many uses has this grant consumed'. Enforcement (#consumeDelegationUseInTransaction, store.ts:7852) counts `... AND proposal_id <> ?` and documents why: 'The row for this very proposal is excluded so a retry of the same decision is not charged twice.' Prediction (delegationUsesByGrantId, store.ts:7892), whose result feeds agency/src/delegation.ts:104 `consumed >= grant.maxUses`, counts every row including that one.
  - *scenario:* proposalId is deterministic in (workspaceId, requestId) — proposal-gate.ts:3009 — and scripts/live-minds.ts:112 lets the operator supply --request. Under a grant with maxUses set, an operator who retries a failed settlement with the same --request re-enters the gate; #policyContext (proposal-gate.ts:599) asks the predictor, which now counts the reservation this very proposal already wrote, and resolveDelegation returns granted:false with nearMiss 'exhausted'. The enforcer would have allowed it. 
  - *fix:* Give delegationUsesByGrantId the same exclusion the enforcer has — take the proposalId being evaluated and count `proposal_id <> ?` — or, better, expose one store method that both callers use with the proposal under evaluation as an argument, so the two halves cannot be edited apart.
- **[DEFECT·low]** `C6 'is this field secret material?'` — `apps/web/index.html:1706`
  - Two word lists for one concept, each missing what the other has: apps/web/index.html:1706 /(?:private|secret|mnemonic|seed)/iu guards Seal file loading; apps/secret-broker/src/channel.ts:55 /(?:authorization|api[_-]?key|token|secret|password|cookie|credential)/iu drives broker redaction.
  - *scenario:* A Seal bundle containing {"apiKey": "..."} or {"password": "..."} loads into the desk without complaint, and the desk's own refusal message frames itself as '本界面拒绝载入私密材料' (this interface refuses to load private material). The repository has already decided elsewhere — in the component whose entire job is secret handling — that apiKey/authorization/password/cookie/token/credential are secret material. Conversely the broker's redactor does not treat privateKey/mnemonic/seed as sensitive, so a priv
  - *fix:* One exported predicate over the union of both lists, used by both surfaces; keep the desk's message enumerating whatever the shared predicate actually checks.
- **[RISKY·low]** `A9 unpadded base64url canonicality` — `packages/colophon-seal/src/schemas.ts:55`
  - Base64UrlSchema's regex /^[A-Za-z0-9_-]+$/u carries the message 'must be unpadded base64url' but accepts strings that encoding.ts:97 decodeBase64Url rejects as non-canonical. Backstopped: every consumer (signatures.ts:104,255,266) decodes, and re-encodes and compares, so the lax schema never decides anything on its own.
  - *scenario:* Not reachable today. It becomes live the moment a consumer treats public_key_spki_base64url or signature_base64url as an identity string without decoding — e.g. keying non-equivocation detection on the encoded form, where two non-canonical spellings of one key would read as two distinct signers.
  - *fix:* Have Base64UrlSchema .refine() through decodeBase64Url so the schema's promise and the encoder's rule are the same code.
- **[RISKY·low]** `A11 Merkle leaf cap 65,536` — `packages/colophon-seal/src/oracles.ts:140`
  - constants.ts:43 MAX_TREE_LEAVES=65_536 is imported by merkle.ts (assertLeaves and IncrementalMerkleAccumulator.append, two enforcement points); oracles.ts:140 hard-codes 65_536. Agree today; nothing links them, and the oracle would silently stop matching the profile if the constant moved.
- **[RISKY·low]** `B2 wsp_ workspace identity` — `apps/worker/src/main.ts:94`
  - A verbatim re-spelling of contracts prefixedUuid('wsp') rather than an import. Probed identical on v1/all-dash/valid cases. It is the surviving half of the same copy that went wrong in B1 — the strongest evidence in this census that a copy agreeing today is not a copy that stays agreeing.
- **[RISKY·low]** `B3 desktop instance token UUID shape (3 implementations)` — `apps/desktop/launcher-template.zsh:129`
  - Three accept-sets for one token shape: launcher-template.zsh:350 generates and checks strict UUIDv4; launcher-template.zsh:129 (status parser) accepts any version, case-insensitively; apps/api/src/main.ts:137 uses z.string().uuid(). They disagree, but the ownership decision is exact string equality (launcher lines 260, 268, 429), so shape laxness authorises nothing — hence RISKY, not DEFECT.
- **[RISKY·low]** `B6 Colophon contextId field schema (min 1 / max 128 / grammar)` — `apps/api/src/server.ts:347`
  - apps/api/src/server.ts:347-352 is a verbatim re-declaration of the contextId field already declared twice in packages/contracts/src/colophon.ts (:87-92 and :107-112). Three copies agreeing today; the API copy exists only because the route body was written locally instead of reusing the contract.
- **[RISKY·low]** `B9 opaque identifier grammar ^[A-Za-z0-9][A-Za-z0-9._~-]*$` — `packages/colophon-seal/src/schemas.ts:45`
  - schemas.ts:45 OpaqueIdSchema and conformance.ts:12 declare the same grammar independently; schemas.ts pairs it with boundedString(160) and conformance.ts does not. Agree on shape, differ on length, and nothing ties them.
- **[RISKY·medium]** `C1 verdict severity ordering + strictest()` — `packages/agency/src/constraint-graph.ts:23`
  - VERDICT_SEVERITY and its strictest-of-two helper are declared twice, byte-for-byte: agency/src/constraint-graph.ts:23 (strictestVerdict) and controller/src/policy.ts:27 (strictest). This is the ordering that decides whether a constraint cap or a base verdict wins — the single most consequential ordinal in the policy layer, and it lives in two packages with no shared definition and no cross-package test.
  - *scenario:* Adding a fifth verdict, or reordering SIMULATION_ONLY relative to CONFIRM_REQUIRED, in one package and not the other makes the constraint graph and the policy engine disagree about which verdict is stricter. Nothing in the type system catches it: both are Record<PolicyVerdict, number> and both remain total.
  - *fix:* Export the ordering (or strictestVerdict) once — @continuum/contracts already owns PolicyVerdict — and have both packages import it.
- **[RISKY·low]** `C3 scope path extracted from a proposal input` — `packages/controller/src/proposal-gate.ts:673`
  - The same three-line rule ('take record.scopePath if it is a string starting with /, else "/"') appears twice in one file: #scopeForProposal at :673 and storedScopePath at :3508. Identical today; the value feeds constraint matching and grantScopeContains, so a divergence would put the decision and the record on different scopes.
- **[RISKY·medium]** `C4 presentation-hash equality (server side) — SEED, already found this round` — `apps/api/src/server.ts:227`
  - Reported here only for the denominator, not as a new finding. After consolidation the rule 'the caller must echo the hash of what the server rendered' still has three mechanisms across 13 sites: requireConfirmedPresentation (server.ts:227, 9 call sites), prepared-plan lookup comparisons (server.ts:1276, 1531, 1650), and a local recompute-and-compare (server.ts:1729 via reviewPresentationSha256). Consolidation reduced the count but did not close the class.
- **[RISKY·low]** `D1 1 MiB request / payload / prompt cap` — `apps/api/src/server.ts:84`
  - 1_048_576 is spelled out at six independent sites for what the desk's own error message calls one thing ('本地 API 的 1 MiB 请求上限'): server.ts:84 MAX_BODY_BYTES, memory-kernel/event-journal.ts:35, minds-adapter/adapter.ts:127, secret-broker/channel.ts:242,322, and apps/web/index.html:1742 and :1791. Raising the server body cap alone would leave the desk pre-refusing uploads the server would now accept.
- **[RISKY·low]** `D2 Seal bundle size: 4 MiB profile vs 1 MiB transport` — `packages/colophon-seal/src/constants.ts:41`
  - MAX_BUNDLE_BYTES=4*1024*1024 is the declared profile bound enforced in bundle.ts:300,308,380; the only way a bundle reaches that code is through a 1 MiB HTTP body (server.ts:84) and a 1 MiB desk pre-check. Two numbers for one question, and the larger one is unreachable. Already disclosed as docs/LIMITATIONS.md #117, which is why this is RISKY and not a finding.
- **[RISKY·low]** `D3 broker request byte limit 32 KiB` — `apps/secret-broker/src/channel.ts:12`
  - BROKER_REQUEST_BYTE_LIMIT (channel.ts:12) and MCP_REQUEST_BYTE_LIMIT (mcp-server.ts:35) are both 32*1024 for the same hop — the MCP server bounds stdio before JSON.parse and the channel bounds the request it forwards. Two names, one bound, no link.
- **[RISKY·low]** `D4 TCP port range 1..65535` — `apps/api/src/main.ts:154`
  - Four implementations, including the shell equivalent the class asks about: apps/api/src/main.ts:154, apps/api/src/server.ts:167 (hostIsLoopback, upper bound only — correct for an Origin authority), scripts/build-desktop-app.ts:135, apps/desktop/launcher-template.zsh:302. All agree on 1..65535 today.
- **[RISKY·low]** `D5 DAY_MS = 24*60*60*1000` — `packages/controller/src/attention-desk.ts:44`
  - Declared identically in attention-desk.ts:44 and attention-rules.ts:11 — the two halves of one ranking/TTL subsystem. One of only three names in the repo declared twice (Q1).
- **[RISKY·low]** `D6 30 s adapter / HTTP request timeout` — `packages/controller/src/proposal-gate.ts:3528`
  - ADAPTER_TIMEOUT_MS (proposal-gate.ts:3528) and REQUEST_TIMEOUT_MS (minds-adapter/http-client.ts:46) are both 30_000 and bound the same nested call. Equal budgets on nested timers is a race: whichever fires first decides the error shape, and raising one silently makes the other the binding constraint.
- **[RISKY·low]** `D7 controller service identity svc_…000101` — `apps/api/src/server.ts:83`
  - The same literal identity is declared in three files: apps/api/src/server.ts:83, apps/worker/src/main.ts:34, and four times inside scripts/live-minds.ts (:336, :563, :727, :907). It is the principal the controller acts as; a mismatch would split one principal's receipt trail in two.
- **[RISKY·low]** `D8 Minds / Bazaar base URL` — `packages/bazaar-trust-lens/src/public-client.ts:23`
  - 'https://api.build.hellominds.ai' is declared as PUBLIC_BAZAAR_BASE_URL (public-client.ts:23) and MINDS_API_BASE_URL (minds-adapter/http-client.ts:28). Same egress host, two owners; an egress-allowlist change touching one leaves the other pointing at the old host.
- **[RISKY·low]** `E3 'aborted' error classification` — `packages/minds-adapter/src/adapter.ts:231`
  - /aborted/iu appears at adapter.ts:231 and http-client.ts:794 to decide whether a failure was a deliberate abort or a real error — the same classification, made twice on the same error object as it crosses one layer boundary.

---

## State transitions no test crosses, and unreachable/dead states

**Population 153** — safe 42, risky 53, defect 58, unknown 0

**How the population was enumerated**

```
POPULATION UNIT = one directed state-transition edge (from,to[,trigger]) that the system's own enforcement layer permits, over the 15 state machines in the repo. Creation edges (ABSENT->X) are excluded so the unit is uniform.

Machine enumeration (reproducible):
(a) SQL-backed state columns: `grep -n "CHECK" packages/storage-sqlite/src/schema.ts | grep -E "state IN|status"` -> action_state.state(10), attention_items.state(5), colophon_projects.state(5), agency_records.status(no CHECK; enum lives in contracts).
(b) contract enums: `grep -rnoE "export const \w*(Status|State|Mode|Phase|Lifecycle)\w*Schema = z.enum" packages/*/src apps/*/src` -> MemoryStatus(9), ActionState(10), PlanTaskStatus(7), GoalStatus(3), DeclarationStatus(3), ColophonProjectState(5), CheckpointLifecycleState(8), ProductionStatus(3, not a machine).
(c) inline per-record statuses: `grep -n "status:" packages/contracts/src/agency.ts` -> 9 agency record kinds (intent, constraint, decision, goal, plan task, delegation grant, repair proposal, capability gap, acquisition candidate).
(d) TS unions: `grep -n "#mode = " packages/storage-sqlite/src/store.ts` -> StoreMode(5).
(e) declared transition relations: `grep -rniE "ALLOWED_.*TRANSITIONS|_TRANSITIONS|allowedLifecycleTransitions" packages/*/src` -> ACTION_TRANSITIONS (store.ts:463), ATTENTION_TRANSITIONS (store.ts:267), ALLOWED_TRANSITIONS (continuum-memory-domain/src/state-machine.ts:22), allowedLifecycleTransitions (colophon-seal/src/assurance.ts:309), reduce
```

**Systemic conclusion**

NOT structurally closed. The class is closed only where a machine has a declared, enforced transition relation, and 9 of the 15 machines have none.

Three structural facts explain 58 of the 153 edges:

1. **Nine of the fifteen machines have no transition relation at all.** All nine agency record kinds (intent, constraint, decision, goal, plan task, delegation grant, repair proposal, capability gap, acquisition candidate) share one storage table whose `status` column has no CHECK constraint (schema.ts:624-635) and one guard: a hardcoded 4-value `TERMINAL_STATUSES = {revoked, expired, superseded, withdrawn}` set (store.ts:7428). Every other terminal-looking status in the system — done_verified, achieved, abandoned, registered, resolved, rejected, accepted, dismissed — is absent from that set, so all 85 of their edges are freely traversable in both directions by any `POST /agency/declare` with kind='updated'. That is 55% of the population and 0 of it is exercised as a stored transition by any test. This is the same shape as the `journalAnchorPath` seed: a safety property that lives in one layer (the derivation, the schema comment) while the write path has no binding to it. Fixing individual instances will not close it; only a per-record-kind transition matrix beside `TERMINAL_STATUSES` will.

2. **Two machines are enforced by a relation that nothing calls.** `assertCheckpointLifecycleTransition` (colophon-seal/src/assurance.ts:330) defines a complete 8-state, 9-edge lifecycle and has zero production callers — its only invocations are in its own unit test. Independently, `NonEquivocationAssessmentSchema.superRefine` forces `checkpoint_lifecycle` to be a pure function of the non-equivocation level, so 5 of the 8 states (constructed, locally_verified, superseded, disputed, key_compromised) can never appear in any record. A reader of a seal bundle sees a field that looks like a live assertion about supersession and key compromise and is not one — the "gated vs absent is one status too few" failure, at the trust boundary where it matters most.

3. **The one true absorbing trap is not the seeded one.** `derivePlanState` does have a path out of 'blocked' (planning.ts:160-166 demotes it back to ready) — the seed was wrong about that, and the real plan-task problem is the opposite: the derived status is never written back and the stored status has no guard. The genuine trap is the Colophon project `disputed` state: `case 'disputed'` (lineage.ts:512) has no state precondition, 3 edges enter it from active/approved/published, no event kind resolves a dispute, `LineageDisputeSchema.status` is `z.literal('open')` so a resolved dispute cannot even be represented, and the `colophon.dispute` capability that reaches it is constructed in production (colophon-controller.ts:766) with **zero test coverage anywhere in the repo**. One dispute permanently freezes a creative project.

Coverage asymmetry, which is the reproducible signal: every edge on the *success* path of 

### Non-SAFE members (36)

- **[DEFECT·high]** `colophon project: `disputed` is an absorbing state — 3 edges enter it (active/approved/published -> disputed), 0 leave toward active/approved/published` — `packages/colophon/src/lineage.ts:512`
  - `case 'disputed'` has no state precondition, so any project can be pushed to disputed; no event kind exists that resolves a dispute, and LineageDisputeSchema.status is z.literal('open') so a resolved dispute has no representation.
  - *scenario:* An owner (or anything holding the human-gated `colophon.dispute` capability) raises one dispute on an approved project. The project can never be approved or published again — `approved` requires state==='active', `published` requires state==='approved'. The only escape, boundary_changed + review_resolved, must resume into 'disputed' because resumeState must equal stateBeforeReview. The Colophon project is permanently frozen with no recorded way back.
  - *fix:* Add a `dispute_resolved` lineage event kind (human actor, names the disputeId, restores the pre-dispute state) and widen LineageDisputeSchema.status beyond z.literal('open'); or, if disputes are meant to be permanent, say so in docs/LIMITATIONS.md and make the capability description say the project is frozen.
- **[DEFECT·high]** `colophon project: active -> disputed (constructed by colophon.dispute, zero tests)` — `packages/controller/src/colophon-controller.ts:766`
  - Constructed in production but no test file in the repo contains the string 'disputed' in a Colophon context — the entry into the absorbing state is completely unexercised.
  - *scenario:* grep -rn "disputed" over all *.test.ts returns zero Colophon hits, so the one call that can permanently freeze a project has never been executed by CI.
  - *fix:* Add a lineage test that disputes an approved project and asserts what the product intends to happen next.
- **[DEFECT·high]** `colophon project: approved -> disputed (constructed, untested, enters the trap)` — `packages/colophon/src/lineage.ts:512`
  - Same unguarded `case 'disputed'`; loses the approval and the selected artifact's publishability with no recovery event.
  - *scenario:* A project approved for publication is disputed; `published` then permanently fails with 'publication record requires the human-approved selected artifact'.
- **[DEFECT·high]** `colophon project: published -> disputed (constructed, untested, enters the trap)` — `packages/colophon/src/lineage.ts:512`
  - A published project can be dropped to disputed and never returned to published.
  - *scenario:* After publication, one dispute permanently marks the project disputed; nothing can restore the published state.
- **[RISKY·medium]** `colophon project: 7 RISKY edges — approved->review_required, published->review_required, disputed->disputed, disputed->review_required, review_required->approved, review_required->published, review_required->disputed` — `packages/colophon/test/lineage.test.ts:516`
  - All 7 are constructable (proved by execution) but the only boundary-review test starts from `active`, so review-resume into approved/published/disputed and every disputed-adjacent edge is untested.
  - *scenario:* review_resolved must match stateBeforeReview exactly; a resume from an approved or published pause is never executed by CI, so a regression that mis-stores stateBeforeReview would silently strand every non-active project in review_required.
- **[DEFECT·high]** `plan task: 12 DEFECT edges — the 6 edges INTO done_verified and the 6 edges OUT of done_verified` — `packages/agency/src/planning.ts:150`
  - planning.ts calls verification-gated completion 'its one non-negotiable rule', but that rule lives only in the derivation. The stored status is whatever POST /agency/declare supplies, agency_records.status has no CHECK and no transition relation, PlanTaskStatus values are not in the store's TERMINAL_STATUSES set, and nothing anywhere reads completionEvidence.observationIds to check the observations exist.
  - *scenario:* Declare a plan task directly as done_verified with completionEvidence.observationIds = ['obs_00000000-0000-4000-8000-deadbeef0001'] — an id that is in no outcome_observations row. The store accepts it, derivePlanState reports derivedStatus='done_verified' with an empty `reasons` array, and the desk shows verified completion for work that never ran. The same absence of a guard lets done_verified be flipped back to pending.
  - *fix:* Validate in commitAgencyTransition that every completionEvidence.observationId resolves to an outcome_observations row with matches_expected=1 for this workspace, and add a per-record-kind transition matrix beside the existing TERMINAL_STATUSES guard (at minimum: done_verified is terminal-except-to-abandoned).
- **[RISKY·medium]** `plan task: 30 RISKY edges — the remaining pending/ready/in_progress/blocked/done_unverified/abandoned cross product` — `packages/storage-sqlite/src/store.ts:7428`
  - Every one of the 42 plan-task edges is constructable through POST /agency/declare with kind='updated'; zero of them are exercised by any test as a STORED transition (the only plan tests exercise derivePlanState, a pure function). The seed observation that 'blocked has no path out' is false for the derivation (planning.ts:160-166 does demote blocked->ready) but true in the sense that the stored status is never written back at all.
  - *scenario:* An abandoned task can be moved to in_progress and a done_unverified task to blocked with no blocker consistency check beyond the schema's own superRefine; no regression test would notice a reducer that started dropping status entirely.
- **[DEFECT·medium]** `checkpoint lifecycle: 7 DEFECT edges touching the 5 unconstructable states constructed / locally_verified / superseded / disputed / key_compromised` — `packages/colophon-seal/src/assurance.ts:309`
  - The only production producer of the checkpoint_lifecycle field is checkpointLifecycleFor(level), which can return exactly 3 of the 8 declared states, and NonEquivocationAssessmentSchema.superRefine (schemas.ts:773-786) forces the field to equal that derivation. The other 5 states can never appear in any record.
  - *scenario:* A reader of a Colophon seal bundle sees `checkpoint_lifecycle` and reasonably assumes 'not superseded, not disputed, not key_compromised' is a live assertion. It is not: those three values are unreachable, so a superseded or key-compromised checkpoint is indistinguishable from a healthy one at this field. The 'gated vs absent' confusion in the memory index applies exactly here.
  - *fix:* Either wire a real lifecycle store that calls assertCheckpointLifecycleTransition, or delete the 5 unreachable states from CHECKPOINT_LIFECYCLE_STATES and record in docs/LIMITATIONS.md that checkpoint_lifecycle is a projection of the non-equivocation level and asserts nothing about supersession, dispute, or key compromise.
- **[RISKY·medium]** `checkpoint lifecycle: pending_non_equivocation -> externally_anchored (guard has zero production callers)` — `packages/colophon-seal/src/assurance.ts:330`
  - assertCheckpointLifecycleTransition is exported and referenced only by its own unit test; no src file calls it, so the entire 9-edge transition relation is unenforced at runtime.
  - *scenario:* Any caller can move a checkpoint from any lifecycle value to any other without the guard firing, because nothing invokes the guard. The transition matrix documents a policy the product never applies.
- **[RISKY·medium]** `checkpoint lifecycle: externally_anchored -> usable (only edge with a test, still unenforced in production)` — `packages/colophon-seal/test/assurance.test.ts:85`
  - Tested in isolation (the N2 floor), but the guard it tests is never called by the product, so the test proves a function, not a behaviour.
- **[DEFECT·medium]** `memory: active -> retracted is dead — 'retracted' has no production transition caller` — `packages/continuum-memory-domain/src/state-machine.ts:33`
  - 'retracted' is in ALLOWED_TRANSITIONS and in HUMAN_TRANSITIONS, MemoryDomainEventType has MEMORY_RETRACTED, domain-event.ts:209 and store.ts:5966 project it — but no controller or API route ever calls transitionMemory with toStatus 'retracted', and no test does either.
  - *scenario:* An owner who wants to withdraw an active memory has no path. The capability appears to exist across four layers (contract enum, transition table, domain event type, store projection branch) and cannot be invoked; the only reachable exit from 'active' is superseded, which requires naming a replacement memory.
  - *fix:* Either add the retract route (memory.retract capability -> humanTransition to 'retracted') or delete 'retracted' from ALLOWED_TRANSITIONS/HUMAN_TRANSITIONS and record it in docs/LIMITATIONS.md, so a reader cannot mistake a never-built capability for a withheld one.
- **[DEFECT·medium]** `memory: active -> expired is dead — no expiry sweep exists` — `packages/continuum-memory-domain/src/state-machine.ts:33`
  - 'expired' is in CONTROLLER_TRANSITIONS and MEMORY_EXPIRED is projected by store.ts:5967, but nothing schedules or performs memory expiry (the attention desk's 'expired' is a different machine).
  - *scenario:* Memories with a validity window never expire; the state is permanently unreachable while three layers claim it is part of the lifecycle.
- **[DEFECT·low]** `memory: proposed -> rejected is unreachable in the product` — `packages/controller/src/capture-controller.ts:442`
  - The only rejection route requires `memory.status !== 'pending_review'` to fail closed, and the capture flow commits proposed -> evidence_bound -> pending_review inside one call, so no memory is ever at rest in 'proposed'. Exercised only by the simulation-isolation unit test (domain-invariants.test.ts:330).
  - *scenario:* The edge exists in ALLOWED_TRANSITIONS but no API path can take it; a reviewer auditing the memory lifecycle counts an escape hatch that does not exist.
- **[DEFECT·low]** `memory: evidence_bound -> rejected is unreachable in the product` — `packages/continuum-memory-domain/src/state-machine.ts:26`
  - Same cause as proposed->rejected: 'evidence_bound' is a within-transaction intermediate that no reader ever observes at rest, and the review route only accepts pending_review. Zero tests.
  - *scenario:* Permitted-but-unconstructable edge; no runtime consequence, but it inflates the apparent size of the memory state machine.
- **[DEFECT·low]** `action: requested -> cancelled is dead schema` — `packages/storage-sqlite/src/store.ts:463`
  - ACTION_TRANSITIONS, the action_state CHECK, ActionEventKindSchema and ActionStateSchema all permit it; `grep "kind: 'cancelled'"` over all src returns nothing. Already recorded as docs/LIMITATIONS.md item 39 — reported here only to keep the denominator honest.
  - *scenario:* An owner who authorizes an action and changes their mind cannot cancel; the effect key stays held until settlement or reconciliation.
- **[DEFECT·low]** `action: authorized -> cancelled is dead schema` — `packages/storage-sqlite/src/store.ts:463`
  - Same as above; docs/LIMITATIONS.md item 39.
  - *scenario:* No production caller and no test; the 'cancelled' state is reachable only from a hand-built event.
- **[DEFECT·medium]** `action: `reconciling` is never observable at rest in production (completion_unknown -> reconciling)` — `packages/controller/src/proposal-gate.ts:2016`
  - The single production site that emits kind:'reconciling' pushes it into the SAME `events` array as the settlement and commits both in one commitActionTransition transaction, so the projected state jumps completion_unknown -> settled_*. Meanwhile IN_FLIGHT_ACTION_STATES (store.ts:423), the action_state_open_effect unique index (schema.ts:696), listUnsettledActions, compileActionReconciliation's accepted set and the 'action_unsettled' attention rule all treat 'reconciling' as a state a reader can encounter.
  - *scenario:* Five code paths branch on a state that no reader can ever see, and the only test that produces it (agency-store.test.ts:961) writes a lone 'reconciling' event through a path production never takes. If the effect-key hold for 'reconciling' were removed, no test would fail — and if the gate were ever changed to commit the two events separately, the untested at-rest behaviour would go live unverified.
  - *fix:* Either drop 'reconciling' from action_state (keep it as a journal-only event kind) or add a test that reopens the store between the reconciling event and its settlement, so the at-rest branches are actually covered.
- **[DEFECT·low]** `action: reconciling -> completion_unknown is unconstructable` — `packages/controller/src/proposal-gate.ts:2080`
  - The store permits it (a `settled` event with outcome completion_unknown from state reconciling), but the forward reconciliation branch computes outcome as `matches ? 'succeeded' : 'failed'` — completion_unknown is only reachable in the `reconcilingCompensation` branch, which emits compensation_settled and never pushes a 'reconciling' event (guarded by state.state === 'completion_unknown').
  - *scenario:* Permitted-but-unconstructable edge; a reader of the store's transition table plans for a reconciliation that ends unknown, and no such path exists.
- **[RISKY·medium]** `action: reconciling -> settled_failed (constructed, untested)` — `packages/controller/src/proposal-gate.ts:2080`
  - A reconciliation that reads a mismatch settles 'failed', which moves the action to settled_failed and RELEASES the effect key (settled_failed is not in IN_FLIGHT_ACTION_STATES). No test exercises it — action-plane.test.ts:710 exercises only the verify-path-unavailable early return, where no events are written at all.
  - *scenario:* A reconciliation reads the target, does not find the expected content, and declares failure — freeing the effect key for a retry. If the read was against a moved/renamed target rather than a genuinely absent effect, the retry re-runs a real-world effect that already happened. The double-send guard this whole plane exists for is untested on exactly this branch.
  - *fix:* Add a reconciliation test whose verify path returns a non-matching hash, and assert both the settled_failed state and that the effect key is released.
- **[DEFECT·low]** `attention: active -> active via `viewed` — `viewed` is a dead event kind with no producer anywhere` — `packages/contracts/src/continuity.ts:198`
  - 'viewed' appears in AttentionEventKindSchema, in the attention_events CHECK constraint, in ATTENTION_TRANSITIONS and in the projection's nextState branch (store.ts:7132) — and `grep "kind: 'viewed'"` over all src returns zero. The only exerciser is a hand-written projection-rebuild fixture (principal-tables.test.ts:606).
  - *scenario:* The card lifecycle advertises a 'viewed' signal that nothing can emit, so 'the owner saw this card' is not distinguishable from 'the owner never opened it'. Any ranking or nudging logic that assumed viewed-tracking exists would be silently wrong.
  - *fix:* Emit 'viewed' from the desk's read path, or remove it from the enum/CHECK/transition table and note it in docs/LIMITATIONS.md.
- **[DEFECT·low]** `attention: active -> active via `surfaced` is unconstructable` — `packages/controller/src/attention-desk.ts:396`
  - ATTENTION_TRANSITIONS allows `surfaced` from {active, snoozed}, but the sole producer #resurfaceSnoozed queries listAttentionItems(..., { states: ['snoozed'] }) — it can never target an active card.
  - *scenario:* Permitted-but-unconstructable self-loop; harmless at runtime but it makes ATTENTION_TRANSITIONS wider than the code that feeds it.
- **[RISKY·medium]** `attention: active -> acted (constructed via attention.act, ZERO tests in the repo)` — `packages/controller/src/proposal-gate.ts:2812`
  - 'acted' is a real, human-gated capability reachable from POST /attention/:cardId (server.ts:204) through the gate to the store, and the string 'acted' appears in zero test files.
  - *scenario:* The owner clicks 'I handled this' on a card. Nothing in CI has ever executed that path — not the presentation hash, not the gate receipt, not the projection to state='acted', not the desk's ['dismissed','acted'] history query (attention-desk.ts:138).
  - *fix:* Add an attention-desk test that acts on a card and asserts state='acted' plus its lifecycle event and gate receipt.
- **[RISKY·low]** `attention: snoozed -> acted (constructed, untested)` — `packages/storage-sqlite/src/store.ts:267`
  - Permitted and constructable (a snoozed card can be acted on directly); no test acts on any card at all, let alone a snoozed one.
  - *scenario:* Acting on a snoozed card must also clear snoozed_until; nothing verifies it does.
- **[RISKY·low]** `attention: snoozed -> dismissed (constructed, untested)` — `packages/controller/test/attention-desk.test.ts:336`
  - Constructable; the only dismiss test (line 343) dismisses an ACTIVE card, so dismissing from snoozed is uncovered.
  - *scenario:* A dismiss from snoozed must clear snoozed_until and release the open-dedupe unique index; untested.
- **[RISKY·low]** `attention: snoozed -> expired (constructed, untested)` — `packages/controller/src/attention-desk.ts:366`
  - #expire lists ['active','snoozed'], so a snoozed card past its TTL expires; the TTL test (attention-desk.test.ts:486) only expires an active card.
  - *scenario:* A card snoozed past its own expiresAt: the ordering between #resurfaceSnoozed (which filters expiresAt > now) and #expire decides whether it resurfaces or dies, and no test pins that ordering.
- **[DEFECT·medium]** `capability gap: 10 DEFECT edges — 4 touching the dead 'acquiring' state, 6 leaving resolved/rejected with no terminality guard` — `packages/contracts/src/agency.ts:726`
  - 'acquiring' has zero producers anywhere in src or tests, so 4 of the 12 edges are unconstructable dead schema. And none of {open,acquiring,resolved,rejected} is in the store's TERMINAL_STATUSES set {revoked,expired,superseded,withdrawn}, so a resolved or rejected gap can be silently reopened by an update.
  - *scenario:* A capability gap the owner explicitly rejected can be flipped back to open by any agency.declare update, and the 'acquiring' status the acquisition pipeline is supposed to set is never set — so a gap under active acquisition is indistinguishable from an untouched one.
  - *fix:* Add {resolved,rejected} to the store's TERMINAL_STATUSES set, and either wire 'acquiring' into the acquisition pipeline or delete it.
- **[RISKY·low]** `capability gap: open -> rejected (constructed, untested)` — `apps/api/src/server.ts:2288`
  - The /agency/records resolve route constructs it; no test posts a rejection.
- **[DEFECT·high]** `acquisition candidate: 8 DEFECT edges — proposed->registered (skips the shadow test), shadow_tested->proposed, and the 6 edges leaving registered/rejected` — `packages/contracts/src/agency.ts:770`
  - The schema comment says "'registered' status therefore asserts a passed shadow test AND that the registry now actually contains the capability", but nothing enforces the proposed->shadow_tested->registered ordering: agency_records has no CHECK, no transition matrix, and none of {proposed,shadow_tested,registered,rejected} is in TERMINAL_STATUSES.
  - *scenario:* An agency.declare update writes status 'registered' on a candidate that is still 'proposed' — no shadow test ever ran — and every downstream reader treats the record's own claim as proof the capability was validated. Symmetrically, a 'registered' candidate can be flipped back to 'rejected' while the code registry still holds the capability, so the record and the registry disagree with nothing to notice.
  - *fix:* Add a per-record-kind transition matrix beside TERMINAL_STATUSES (acquisition: proposed->shadow_tested|rejected, shadow_tested->registered|rejected, registered/rejected terminal).
- **[RISKY·low]** `acquisition candidate: proposed->rejected and shadow_tested->rejected (constructed via declare, untested)` — `packages/controller/src/acquisition.ts:74`
  - 'rejected' has zero src producers for this record kind; reachable only through a caller-supplied declare update, and untested.
- **[DEFECT·medium]** `goal: 4 DEFECT edges leaving achieved/abandoned — achievement is silently revocable` — `packages/contracts/src/agency.ts:267`
  - GoalStatus achieved/abandoned are semantically terminal but are not in the store's TERMINAL_STATUSES set, and no code anywhere writes them (docs/LIMITATIONS.md item 41 notes GoalStatus.achieved has no readers; it also has no writers). Proved reversible by execution.
  - *scenario:* A goal marked achieved can be flipped back to open, and an abandoned goal to achieved, with no record that the completion claim was withdrawn — the same shape as the plan-task done_verified defect one layer up.
  - *fix:* Add 'achieved' and 'abandoned' to TERMINAL_STATUSES, or require an explicit reopen record.
- **[RISKY·low]** `goal: open->achieved and open->abandoned (constructable, zero producers, zero tests)` — `packages/contracts/src/agency.ts:280`
  - grep for `status: 'achieved'` and `status: 'abandoned'` in src returns 0 hits and in tests returns 0 hits; the completionCondition field that would justify the transition has no reader (docs/LIMITATIONS.md item 41).
  - *scenario:* Nothing in the product can mark a goal achieved, so a completed goal stays open forever unless the owner hand-declares it.
- **[DEFECT·medium]** `repair proposal: 4 DEFECT edges leaving accepted/dismissed` — `packages/contracts/src/agency.ts:694`
  - Neither 'accepted' nor 'dismissed' is in TERMINAL_STATUSES, so a repair the owner dismissed can be reopened, or an accepted repair un-accepted, with no guard.
  - *scenario:* A correction the owner explicitly dismissed reappears as open on the desk after any agency.declare update, with no audit distinction from a genuinely new repair.
- **[RISKY·low]** `repair proposal: open -> accepted (constructed, untested)` — `apps/api/src/server.ts:2288`
  - The resolve route constructs it (`status: parsed.status` restricted to accepted|dismissed); `grep "'accepted'"` in tests returns 0 hits.
- **[RISKY·low]** `intent: active -> withdrawn (constructable, no producer, untested as a stored transition)` — `packages/contracts/src/agency.ts:95`
  - 'withdrawn' is in DeclarationStatus and in TERMINAL_STATUSES (so it is correctly terminal), but no src code sets it — an intent can only be withdrawn by hand-posting the record.
  - *scenario:* There is no withdraw-intent capability; the owner's only way to retire an intent is supersession.
- **[RISKY·low]** `constraint: active -> withdrawn (constructable, no producer, untested as a stored transition)` — `packages/contracts/src/agency.ts:177`
  - Same as intent: correctly terminal, but nothing constructs it.
  - *scenario:* A declared constraint can only be superseded, never withdrawn, through any product path.
- **[RISKY·medium]** `delegation grant: active -> expired (constructable, no producer, untested)` — `packages/contracts/src/agency.ts:404`
  - 'expired' is terminal and correctly guarded, but nothing writes it — expiry is evaluated at decide time from expiresAt rather than being materialised into the record status.
  - *scenario:* A listing of grants by status never shows any grant as expired; a reader filtering `status='active'` sees grants that policy will refuse. The gap between the stored status and the effective one is invisible to every status-based query.
  - *fix:* Either materialise expiry on read/sweep, or stop listing grants by stored status.

---

## Recovery / repair / reset / rebuild / bootstrap / force paths that can erase or re-bless evidence

**Population 31** — safe 17, risky 11, defect 3, unknown 0

**How the population was enumerated**

```
Population = every code path or documented operator procedure whose purpose is to return a subsystem from failed/interrupted/degraded/mistrusted to working/trusted (recover, repair, reset, rebuild, bootstrap, re-bless, replace, roll back, acknowledge, reconcile, compensate). Union of six reproducible queries run from /Users/r/Documents/ChatGPT/香港黑马, then deduped to distinct operator-reachable paths. Q1 store-level authorization switches + migration branches: `grep -nE 'allowJournalAnchorBootstrap|allowJournalAnchorReplacement|allowSchemaMigration|inspectOnly|migrationRehearsal|rebuildProjections|v3MigrationShape|CONTINUUM_SQLITE_V6_TO_V9_AGENCY_PROJECTION|markLockedByAnotherProcess' packages/storage-sqlite/src/store.ts` (61 hits -> 11 distinct paths). Q2 recovery-purpose capabilities: `grep -oE "capabilityId: '(conflict\.resolve|simulation\.promote|colophon\.boundary\.resolve|colophon\.recall\.reconcile|colophon\.seal\.import|agency\.repair\.propose|action\.reconcile|action\.compensate)'" packages/controller/src/capabilities.ts` (8; action.reconcile counted twice for its two distinct branches -> 9). Q3 operator scripts: `node -e "const s=require('./package.json').scripts;console.log(Object.keys(s).filter(k=>/anchor|broker|desktop|smoke|worker/.test(k)).join(' '))"` -> desktop:build desktop:install worker:start smoke journal-anchor:bootstrap journal-anchor:verify secret-broker:build secret-broker:install secret-broker:verify. Q4 env escape hatches actually read: `grep -rhoE "e
```

**Systemic conclusion**

Not structurally closed — but the residual failure has shifted, and that is the census's real finding. Of 31 recovery paths, everything that travels the ProposalGate (9 of 9 recovery-purpose capabilities) or the append-only journals (attention lifecycle, colophon lineage, kernel snapshot restore) is SAFE by construction: the gate forces a receipt bound to the exact execution input, and authority tables are insert-only with digest chains. The class is genuinely closed there. It is NOT closed at the three boundaries the gate does not reach: (1) store-open-time trust decisions (anchor bootstrap/replacement/coverage-upgrade, schema migration, projection rebuild), (2) host-filesystem installers (secret broker, desktop bundle), (3) doc-only escape hatches. The seed defect's fix reveals the pattern precisely: the anchor replacement now has a gate AND an append-only `journal_anchor_bindings` row that says `replacement` — and it is still a DEFECT, because `status()` has no field for it, `journal-anchor.ts` prints the identical `bootstrapped_and_verified` string, and the repo's own regression test has to drop to raw SQL to observe it. The class was treated as 'add a gate and an audit row'; the missing half is 'make the audit row reachable from the surface the owner actually reads'. Two of the three DEFECTs are exactly that shape (anchor replacement, secret-broker reinstall records the new digests but never the replaced ones), and 6 of the 11 RISKYs are the same shape one notch weaker (coverage upgrade, migration, rebuildProjections, compensation-reconcile, restore procedure, bundle/broker rebuild). A single structural rule would close the remainder: every recovery path must write a receipt naming the prior state it overwrote, and every such receipt must be readable through `status()` / `/api/status` — i.e. re-blessing must be a first-class, queryable event, not an internal table only the verifier reads.

### Non-SAFE members (14)

- **[DEFECT·high]** `Journal-anchor ANCHOR REPLACEMENT branch (--confirm-anchor-replacement / allowJournalAnchorReplacement)` — `packages/storage-sqlite/src/store.ts:1949`
  - The gate the seed fix added works, and the append-only `journal_anchor_bindings` row does record binding_kind='replacement' — but NO product surface reads that table, so after a replacement the observable state is byte-identical to a machine that was never touched.
  - *scenario:* Owner (or an attacker with the flag) rolls the primary DB back to an older copy, deletes the anchor file, and runs `journal-anchor.ts bootstrap --confirm-verified-recovery-baseline --confirm-anchor-replacement`. The CLI prints exactly the same line as a first-ever bootstrap; `journal-anchor:verify` afterwards prints `outcome: verified, issues: []`; `store.status()` is deep-equal to the never-tampered pair; `/api/status`, the web header and the launcher's integrity warning all read `authorityInte
  - *fix:* Surface the ledger. Add `journalAnchorBindings: {sequence, kind, blessedAt}[]` (or at least `anchorRebindCount` + `lastBindingKind` + `lastBlessedAt`) to `status()` at store.ts:8578 so it flows to /api/status, the web header and the launcher; make `journal-anchor.ts` emit `outcome: 'rebootstrapped_after_replacement'` (distinct from `bootstrapped_and_verified`) and have `verify` always echo the bin
- **[DEFECT·high]** `Secret-broker reinstall (`pnpm secret-broker:install`) — the only remediation for a detected binary mismatch` — `scripts/install-secret-broker.ts:406`
  - On commit the installer `rmSync`s every `.previous-<txn>` copy and overwrites `install-state.json` with only the NEW digests; nothing anywhere records the digests it replaced or that `verify` had flagged a mismatch.
  - *scenario:* `scripts/verify-secret-broker.ts` reports `INSTALLED_FILE_DIGEST_MISMATCH:.../bin/continuum-secret-broker` — the Keychain-authorized broker binary has been swapped. The documented remediation (scripts/README.md line 19, apps/secret-broker/README.md line 51) is to re-run the installer. It overwrites the hostile binary, deletes the quarantined previous copy, and rewrites install-state.json; the next `verify` is clean. The forensic artifact — what the hostile binary was, when it appeared, that a mi
  - *fix:* Hash every pre-existing destination in `preparePlan` (store.existing is already stat'ed at line 285) and write a `replacedFiles: [{path, previousSha256, previousMode}]` array plus the prior transactionId into install-state.json. Append install receipts to `<installRoot>/install-history.jsonl` (0400, append-only) instead of replacing a single file, and quarantine `.previous-<txn>` under `<installRo
- **[DEFECT·medium]** `CONTINUUM_ACKNOWLEDGE_DANGLING — documented dangling-interaction acknowledgement` — `docs/ARCHITECTURE.md:313`
  - Six documents describe an API-side gate on dangling STARTED interactions plus this env var as the escape hatch. No code reads the variable, the API has no such gate, and neither this nor the implemented `--acknowledge-dangling` CLI flag writes any audit row naming what was acknowledged.
  - *scenario:* A `scripts/live-minds.ts` run crashes between the Minds reply and the local commit, leaving a STARTED-only interaction (a possible real Cognition spend with no receipt). Following apps/api/README.md:66 / ARCHITECTURE.md:313 / LIMITATIONS 76 / ADR-006:68 / TEST_REPORT.md:312, the operator reviews the audit trail, exports `CONTINUUM_ACKNOWLEDGE_DANGLING=min_<uuid>` and restarts the API. The API starts — but it would have started with the variable unset too, because it never checked. The operator n
  - *fix:* Make the acknowledgement a recorded act, then make the docs match it. Add an append-only `mind_audit_events` row (or a dedicated `dangling_acknowledgements` authority table) carrying interactionId, operatorUserId, reviewedAt and the reviewer's stated finding, written by both `--acknowledge-dangling` in live-minds.ts and any API-side gate. Until an API gate exists, correct apps/api/README.md:66, AR
- **[RISKY·medium]** `Journal-anchor coverage upgrade in place (v1/v2 -> v3 checkpoint appended under allowBootstrap)` — `packages/storage-sqlite/src/store.ts:2093`
  - Promotes auxiliary journal heads that the old anchor never covered into the new trusted baseline; the append-only checkpoint chain does record it (old payload retained, new one appended), but `journal-anchor.ts` prints the same `bootstrapped_and_verified` and no product surface reports that coverage changed.
  - *scenario:* Restoring a registered backup whose anchor is v1/v2 (BACKUP_MANIFEST has both), then running the documented `journal-anchor:bootstrap`, blesses the restored action/agency/receipt/spend journals as the v3 baseline even though the old anchor never verified them.
- **[RISKY·medium]** `Schema migration (allowSchemaMigration) — additive released path` — `packages/storage-sqlite/src/store.ts:1670`
  - Writes no record that it ran, and no shipped entry point can perform it — `allowSchemaMigration: true` appears only under packages/storage-sqlite/test/**, yet journal-anchor.ts:94 tells the operator to 'run the separately approved schema migration'.
  - *scenario:* Restoring one of the four Schema-v10 recovery points registered in BACKUP_MANIFEST onto the current v12 build: the desk refuses to open the database, and the health tool names a remediation that does not ship. It fails honestly (not silently), which is why this is RISKY not DEFECT.
  - *fix:* Add a `schema_migrations` append-only table (from_version, to_version, applied_at, build_id, pre/post authority digest) written inside the migration transaction, and ship `scripts/migrate-schema.ts` with the same explicit-confirmation shape journal-anchor.ts uses.
- **[RISKY·medium]** `rebuildProjections() — unconditional projection replay on every writable open` — `packages/storage-sqlite/src/store.ts:6253`
  - DELETEs and re-derives memory_current, memory_evidence, memory_conflicts, memory_search, source_events, projection_heads, attention_items, agency_records, action_state and colophon_projects on every open, reporting `issues: []`; any projection drift — a real tamper signal — is erased with no word to the owner.
  - *scenario:* An attacker with filesystem write access edits a projection row (e.g. flips an action_state to settled_succeeded, or plants a projection head). The next launch silently rewrites it from the authority journals and reports the store as fully verified; the owner never learns anything was touched.
  - *fix:* Digest each projection table before the rebuild and compare to the post-rebuild digest; when they differ, push a `projection drift corrected: <table>, <n> rows differed` entry into `#issues` (non-fatal) so a rebuild that changed something says so.
- **[RISKY·medium]** `action.reconcile — interrupted-compensation branch` — `packages/controller/src/proposal-gate.ts:2035`
  - Treats 'the target no longer reads what the forward effect wrote' as proof of reversal, and a `completion_unknown` compensation outcome maps to state `settled_succeeded` (store.ts:497), which is not in IN_FLIGHT_ACTION_STATES — so the effect key is released and the action drops out of listUnsettledActions and off the attention desk.
  - *scenario:* A compensation whose reversal cannot be proven either way settles as `settled_succeeded`. The action disappears from `attention.unsettled-action` (attention-rules.ts:215 reads listUnsettledActions, which excludes settled_succeeded), the effect key frees up, and a fresh request can run the same real-world effect again. The honest detail text survives only inside the action_events journal. The `forwardObserved === null` sub-branch is unreachable because commitActionTransition (store.ts:7588) force
- **[RISKY·low]** ``committed_v4_with_stale_v3_stamp` header recovery` — `packages/storage-sqlite/src/store.ts:1711`
  - Silently bumps user_version 3 -> 4 for the exact shape v3MigrationShape classifies as fully committed, recording nothing; the three-way classification refuses mixed shapes, which keeps it narrow.
  - *scenario:* A database whose v4 transaction committed but whose stamp lagged is repaired in place; no artifact records that the header was ever inconsistent.
- **[RISKY·low]** `LOCKED_BY_ANOTHER_PROCESS reclassification of a BUSY open` — `packages/storage-sqlite/src/store.ts:1572`
  - When the whole open throws SQLITE_BUSY, verification may never have completed, yet the issue text asserts 'Continuum is not reporting damage'. It is a distinct non-READ_WRITE mode and authorityIntegrity still computes to 'failed', so the launcher does warn.
  - *scenario:* A database that is both locked and genuinely damaged is described to the owner as merely contended, on evidence the code did not gather.
- **[RISKY·low]** `Attention condition retirement (recorded as kind `expired`)` — `packages/controller/src/attention-desk.ts:360`
  - Two different causes — TTL decay and 'the rule no longer derives this condition' — persist as the same event kind; disambiguation requires comparing occurredAt to card.expiresAt or recomputing the deterministic id seed 'condition-retired'.
  - *scenario:* A later audit of the attention journal cannot tell whether a card about, say, a dangling interaction went away because the problem was resolved or because its clock ran out. The live sweep result does separate `expired` from `retired`, so only the durable record is ambiguous.
- **[RISKY·low]** `build-secret-broker staging rollback (.previous root)` — `scripts/build-secret-broker.ts:127`
  - Renames the existing output root aside, then `rmSync`s it on success — the previous build's bytes are destroyed with no record. Mitigated: this is regenerable build output, and moduleCacheRoot uses force:false.
  - *scenario:* Rebuilding over a tampered dist/native destroys the artifact before anyone hashes it.
- **[RISKY·low]** `Desktop bundle replace + rollback (publishPreparedBundle)` — `scripts/build-desktop-app.ts:392`
  - Deletes the replaced Continuum.app on success with no record of its prior content. Mitigated: replaceableBundle() refuses symlinks and any destination whose CFBundleIdentifier is not Continuum's, and rollback is restored on failure.
  - *scenario:* A tampered launcher bundle carrying the same bundle id is silently overwritten by `pnpm desktop:install`; no artifact records what was there.
- **[RISKY·low]** `journal-anchor:verify consistent-snapshot copy into .agent-tmp` — `scripts/lib/sqlite-verification-snapshot.ts:45`
  - Writes a full copy of the live authority database and anchor into `<repo>/.agent-tmp/`, which repository-boundary.ts ignores and BACKUP_POLICY excludes; cleanup is best-effort and does not run if the process is killed.
  - *scenario:* A verify run that is interrupted leaves a complete copy of every memory, receipt and audit row inside the repository, invisible to the independence gate and outside the backup inventory.
- **[RISKY·medium]** `Documented backup restore procedure (BACKUP_POLICY §恢复规则 + per-backup restore_method)` — `BACKUP_POLICY.md:77`
  - The procedure itself is careful (stop writers, keep the failing version, verify per-file SHA-256, restore the matching anchor, run journal-anchor:verify), but the registered recovery points carry v1/v2 anchors and Schema-v10 databases, and the surfaces an owner actually looks at after a restore — launcher integrity dialog, web header, /api/status — read only `authorityIntegrity` and never `journalAnchorCoverage` or `journalTailAnchor`.
  - *scenario:* After restoring a v2-anchor backup, the desk reports 完整性 verified while the anchor excludes mind_audit_events, delegation_uses, rate_limit_consumptions, simulation_records, validated_extractions, grounded_receipts, attention_events and journal_anchor_bindings — a rollback of the spend or authorization-usage journals is undetected. Only the CLI `pnpm journal-anchor:verify` says `verified_reduced_coverage`, and BACKUP_POLICY does name it, which is why this is RISKY rather than DEFECT.
  - *fix:* Have the launcher's open_ui warning and the web header fail-loud on `journalAnchorCoverage !== 'all_authority_journals'` and on `journalTailAnchor !== 'verified'`, not just on authorityIntegrity.

---

## Documentation claiming a control the implementation does not enforce

**Population 111** — safe 38, risky 5, defect 3, unknown 65

**How the population was enumerated**

```
Two-step, both reproducible. (1) RAW UNITS — `python3 /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/class/docclaims/enumerate.py <out>` splits each target doc into list-items/table-rows/paragraphs outside code fences and keeps every unit matching /必须|不得|不能|禁止|拒绝|失败关闭|强制|只能|永不|恒为|恒非|校验|验证|绑定|保证|MUST|SHALL|REQUIRED|refuse|require|guarantee|prevent|reject/ over docs/INVARIANTS.md, docs/CLAIMS.md, README.md, docs/CAPABILITIES.md, docs/MEMORY_MODEL.md, docs/MINDS_PROTOCOL.md, docs/ARCHITECTURE.md, docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md and docs/adr/*.md (18 files) => 625 raw units (71/59/25/109/18/31/56/140 + 116 across 10 ADRs). (2) CENSUS UNIT = one DISTINCT falsifiable control claim. Tier A spine = `grep -cE '^[0-9]+\. \*\*' docs/INVARIANTS.md` => 79 (the doc says "~20"; it is actually 79). Tier B = 32 distinct controls asserted in the other 17 files that are NOT a restatement of a Tier A invariant; docs/CAPABILITIES.md is excluded from Tier B because line 3 declares it GENERATED from packages/controller/src/capabilities.ts, so its 109 units are a machine projection of the registry rather than an independent claim (I verified the projection by importing CAPABILITY_REGISTRY: 26 entries, matching the table). TOTAL POPULATION = 79 + 32 = 111. Colophon-Seal spec normative MUST/必须 block (81 units) is counted as ONE Tier-B member because docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md:22-29 explicitly scopes the whole block as a ca
```

**Systemic conclusion**

NOT structurally closed — closed only where we happened to look. The decisive evidence is negative and mechanical: `grep -rn "INVARIANTS" scripts/ tests/` returns ZERO hits. No gate, test, or script in the repository reads docs/INVARIANTS.md. All 79 normative invariants and all 32 other control claims are linked to enforcing code by nothing but manual review — which is precisely the mechanism that produced the three seed defects. The only traceability artifact, docs/COLOPHON_TRACEABILITY.md, is a hand-maintained 12-row markdown table covering Colophon + Seal only (it does not cover memory, gate, agency, action-plane, anchor, API or transport invariants), and being prose it is subject to the same drift it is supposed to detect. Consequently the class regenerates every time code moves: 65 of 111 members (59%) could not be adjudicated in this pass because no artifact points from the claim to its enforcing line, and I had to rediscover each enforcement point by grep. The three DEFECTs found share ONE shape and it is the shape recorded in memory as "gated vs absent is one status too few": docs describe a capability as credential-gated or contractually restricted, while the implementation has either no wiring at all (Ask-Mind explanation route: `trustLensProviderFactory` is supplied by exactly one file in the repo and it is a test) or no restriction at all (HttpMindsClient `baseUrl` is an unvalidated option). A structural fix has to make the claim executable: give every numbered invariant an id, require each id to name at least one test that attempts the forbidden thing, and fail `pnpm check` on an invariant with no bound negative test — otherwise the next audit re-derives the same 111-row table by hand.

### Non-SAFE members (8)

- **[RISKY·medium]** `INV1 独立仓库 / ADR-004 severance is machine-enforced` — `docs/INVARIANTS.md:5`
  - scripts/lib/repository-boundary.ts:17-23 ignoredNames contains '.agent-tmp', so anything parked there is invisible to the independence gate — the already-reported 133MB predecessor copy blind spot is still open in the ignore list.
  - *scenario:* A predecessor-project tree copied under .agent-tmp/ satisfies `pnpm verify:boundary` while the repository is not in fact severed.
  - *fix:* Scan .agent-tmp for foreign-repo markers (or refuse to run the gate while it is non-empty) instead of skipping the directory.
- **[RISKY·low]** `INV8 污点由事实推导 (taint recomputed at execute; caller labels ignored)` — `docs/INVARIANTS.md:21`
  - Enforcement located (proposal-gate.ts re-derives taint from stored evidence via combineTaint and pins mind/stateless to external_untrusted) but no probe attempted a downgraded caller label, so 'caller cannot downgrade' is asserted, not demonstrated.
  - *scenario:* A caller supplying evidence.taint='user_authored' for mind-sourced evidence would only be caught if the gate re-reads storedEvidence on every branch; branch coverage was not verified.
  - *fix:* Add a negative test that submits a downgraded taint label on each gate entry point and asserts the verdict is unchanged.
- **[RISKY·low]** `INV38 告知义务须被执行 (notifyOwner capabilities must deterministically yield an owner-visible card)` — `docs/INVARIANTS.md:92`
  - The rule exists and correctly excludes the attention domain, but derivation is pull-based and windowed: attention-rules.ts:18 NOTIFY_WINDOW_MS = 3 days and the rule filters on withinNotifyWindow, so an obligation whose card is never derived inside 3 days is silently discharged as if satisfied.
  - *scenario:* An export.continuity.brief or action.compensate executes; the worker/desk is not run for four days; the effect_notice card is never derivable and the owner is never told, while the invariant reads as an unconditional guarantee.
  - *fix:* Either persist an undischarged-notification queue that does not age out, or state the 3-day bound in INVARIANTS 38.
- **[DEFECT·medium]** `TB01 CLAIMS: 服务端环境与 active binding 完整时开放 Personal Trust Lens explanation 路径` — `docs/CLAIMS.md:72`
  - Materially overstated: the route is described as credential-gated, but no shipped code path can ever open it — apps/api/src/main.ts never supplies trustLensProviderFactory and no environment variable is read for it, so the capability is ABSENT, not gated. Same claim in README.md:77 ('只有服务端完整配置后才暴露一个两步确认的 Ask Mind 路径') and docs/ARCHITECTURE.md:308 ('它是 API 唯一的真实 Minds 调用路由').
  - *scenario:* An operator (or a reviewer reading CLAIMS/README/ARCHITECTURE) sets MINDS_BUILDER_API_KEY plus a valid CONTINUUM_MIND_ID expecting the two-step Ask Mind path to become available, and concludes from the persistent 'not_configured' that their credential or binding is wrong. It never becomes available in any shipped entry point. The runtime message itself reinforces the false affordance.
  - *fix:* Either wire main.ts to build the provider from the server-side credential, or change CLAIMS/README/ARCHITECTURE and the /api/status text to say the explanation route is not wired into any shipped entry point (present only under test injection).
- **[DEFECT·medium]** `TB02 LIMITATIONS 74: Minds 个性化解释已构建并接入桌面 API` — `docs/LIMITATIONS.md:304`
  - '已接入桌面 API' (wired into the desktop API) is false for every shipped entry: only apps/api/test/trust-lens-api.test.ts constructs the provider. This is the correction channel itself carrying the overstatement, so a later entry cannot be said to supersede it.
  - *scenario:* LIMITATIONS is the doc the owner treats as the honest ledger; a reader relying on entry 74 believes only the credential is missing, when the integration point is missing too.
  - *fix:* Amend entry 74 with a correction line: the option exists on ContinuumApiOptions but no shipped entry point supplies it; it is exercised only by a test.
- **[DEFECT·low]** `TB03 MINDS_PROTOCOL: 第一方传输固定服务地址，调用者不能传入任意上游 URL` — `docs/MINDS_PROTOCOL.md:25`
  - False as written: HttpMindsClientOptions exposes an unvalidated `baseUrl` (http-client.ts:323, 343) and the constructor accepts any string, sending the x-api-key header to whatever host is supplied. Only createMindsClientFromEnvironment (the sole production constructor) omits it, so the control is by convention, not enforcement.
  - *scenario:* Any future call site (or a merged branch that copies the test's construction pattern) can redirect the whole first-party transport, credential header included, to an arbitrary host, while MINDS_PROTOCOL §1 and CLAIMS both assert this is impossible.
  - *fix:* Validate baseUrl against MINDS_API_BASE_URL (or drop the option and inject fetchImpl only), so the test seam cannot widen the stated contract.
- **[RISKY·medium]** `TB04 README: verify:boundary 在机器门禁中强制 ADR-004 边界` — `README.md:5`
  - Same blind spot as INV1 — the gate skips .agent-tmp, so the enforcement is real but not total; already reported this round, not re-raised as novel.
- **[RISKY·low]** `TB17 MEMORY_MODEL: confidence 仅存在于 Proposal 候选，Materialize 后被丢弃` — `docs/MEMORY_MODEL.md:42`
  - Structurally supported (modelConfidence is optional on MemoryCandidateSchema at contracts/src/memory.ts:71 and absent from MemoryRecordSchema at :109) but materializeProposal was not executed to confirm the value is actually dropped rather than carried on a side field.
  - *scenario:* If materialize copied confidence into rationale or an extension field, provider confidence would reach authoritative state while both schemas still look clean.
  - *fix:* Add an executed assertion that the materialized MemoryRecord's canonical JSON contains no substring of the candidate's modelConfidence.

---

## Real (non-test) callers still exercising an older contract

**Population 30** — safe 25, risky 3, defect 1, unknown 1

**How the population was enumerated**

```
cd /Users/r/Documents/ChatGPT/香港黑马 && { find scripts -type f -name '*.ts'; find apps -type f \( -name '*.ts' -o -name '*.html' -o -name '*.zsh' \) -not -path '*/dist/*' -not -path '*/test/*' -not -name 'vitest.config.ts' -not -name 'server.ts' -not -name 'scanner.ts'; echo 'packages/bazaar-trust-lens/src/cli.ts'; } | sort   ->  30 lines. Definition: every non-test entry point that reaches an internal Continuum contract WITHOUT a compile-time link to it (dynamic `import(<dist>.js)` + hand-written cast, HTTP, spawn/exec, or on-disk format), plus every shipped bin/CLI. server.ts and scanner.ts are excluded as the callee libraries (they are compile-linked and move with the code); the four package.json "bin" targets (grep -n '"bin"' packages/*/package.json apps/*/package.json) all resolve to files already in the list (apps/worker/src/bin.ts, apps/colophon-verifier/src/cli.ts, apps/secret-broker/src/{cli,mcp-server}.ts, packages/bazaar-trust-lens/src/cli.ts); there is no top-level bin/ directory.
```

**Systemic conclusion**

NOT structurally closed — the class is closed only at the instances the seed fix happened to touch (scripts/operational-smoke.ts). The gate has exactly one executable path that drives a real non-test caller against the real contract end to end (`scripts/operational-smoke.ts`, added for that reason), and it covers only the HTTP calls that script itself happens to make. The single largest caller in the population — apps/web/index.html, 3355 lines, ~30 endpoints, the owner's only GUI — is verified only by regex/static assertions in tests/web-accessibility.test.ts; its two behavioural tests extract a snippet and feed it HAND-WRITTEN inputs. That is precisely how the defect survived: the guard test at tests/web-accessibility.test.ts:388 feeds `'b'.repeat(64)`, a bare-hex digest the server has never emitted, so the guard agrees with the test by construction while rejecting every real server response. The full root gate PASSED (747 tests) at 2026-08-11T07:17:41Z — 15 minutes before I found it — with the desk's entire authority-write path dead. Two structural gaps remain: (1) no gate step executes a caller's own code against a live server for apps/web/index.html, scripts/live-minds.ts (7 network subcommands), scripts/install-secret-broker.ts or scripts/verify-secret-broker.ts; (2) `allowSchemaMigration` has ZERO non-test callers, so the remediation scripts/journal-anchor.ts prints on a version mismatch is unreachable — latent only because the live DB is v12 and CONTINUUM_SQLITE_SCHEMA_VERSION is 12. The shape that DOES work is apps/desktop/launcher-template.zsh: it is the one non-test caller driven against a real HTTP server by a real test (tests/desktop-launcher.test.ts, 834 lines), and it is clean — I re-confirmed it live. Closing the class means extending operational-smoke.ts (already in the gate) to run the extracted desk program against the real API, exactly as reproduced in scratch: 15 GETs + every guarded write flow.

### Non-SAFE members (4)

- **[DEFECT·critical]** `apps/web/index.html — server-published presentation hash format` — `apps/web/index.html:1046`
  - The desk's `requireServerPresentation` guard validates the server's `renderedContextSha256` with /^[0-9a-f]{64}$/, but the API publishes the contracts' prefixed form `sha256:<64 hex>` (Sha256DigestSchema, packages/contracts/src/primitives.ts:62-64) — so every guarded write is refused before it is sent.
  - *scenario:* Owner opens Continuum.app and clicks any authority write: 写下并保存 (note capture), 批准/拒绝候选记忆 (memory review), 声明意图/约束 (agency.declare), 请求本机导出动作 (action.request), 执行/对账/补偿动作 (action execute/reconcile/compensate), 处理注意力卡片 (dismiss/act/snooze), or 采纳方向 N (simulation promotion). The server answers the presentation request 200 with a valid prefixed digest; the page throws before sending the mutation and shows '未完成：… 未返回完整 server presentation 与其 SHA-256；为避免页面替用户自我确认，本次写入已阻止。' — a message that blames the
  - *fix:* apps/web/index.html:1046 -> !/^sha256:[0-9a-f]{64}$/u.test(renderedContextSha256). Then fix the test that hid it: tests/web-accessibility.test.ts:383-392 feeds 'a'.repeat(64)/'b'.repeat(64), inputs the server never emits — replace with the real prefixed form, and better, add a gate step that drives the extracted desk program against a live server (the operational-smoke.ts pattern) so a fabricated 
- **[RISKY·medium]** `scripts/verify-secret-broker.ts — machine-wide 'no credential in any process environment' invariant` — `scripts/verify-secret-broker.ts:549`
  - Exits 1 today. Its `ps eww -ax` invariant is violated by another shipped caller in the population (apps/api/dist/src/main.js), which carries MINDS_BUILDER_API_KEY in its own process environment whenever it is started from a shell that exported it.
  - *scenario:* Operator starts the API by hand from a shell that has the Builder key exported (any start not through the desktop launcher's `env -i` allowlist), then runs `pnpm secret-broker:verify`: the broker verification reports failed/exit 1 naming a credential leak, even though the broker install itself is intact (every path, mode, hash, install-state, MCP probe and CLI probe passed). HONEST CAVEAT: the two holder processes observed today were started 15:11 by a concurrent session running the same census,
  - *fix:* Decide which caller owns the invariant. Either apps/api/src/main.ts deletes MINDS_BUILDER_API_KEY/BUILDER_API_KEY from process.env immediately after the config read (it already refuses to build a spend-capable transport — see its own header comment), or verify-secret-broker.ts scopes the scan to processes it can attribute and reports an inherited-but-unused credential as a distinct, lower-severity
- **[RISKY·medium]** `apps/api/src/main.ts — inherited credential is refused but not scrubbed` — `apps/api/src/main.ts:16`
  - The header comment states this entry 'deliberately never constructs a spend-capable Minds transport: inheriting a credential from a parent shell must not silently widen a loopback UI into a paid surface' — but it leaves the inherited value in its own process environment, where `ps eww` and any child process can read it.
  - *scenario:* A shell that exported MINDS_BUILDER_API_KEY starts the API; the key sits in the API process environment for the life of the server and is inherited by anything it spawns, while the code comment asserts the opposite property. `pnpm secret-broker:verify` then fails closed on a credential-exposure code (see the paired finding). The entry point itself is otherwise correct — every other contract it uses (workspace/mind/user id validation, port, web index lstat, anchor env, Store open, SIGTERM shutdow
  - *fix:* After reading the three required env vars, `delete process.env['MINDS_BUILDER_API_KEY']; delete process.env['BUILDER_API_KEY'];` so the stated property is enforced rather than asserted, and add a regression test that starts main.js with the key set and asserts it is absent from the child's /proc-equivalent environment.
- **[RISKY·medium]** `scripts/journal-anchor.ts — remediation names a migration path no shipped caller can perform` — `scripts/journal-anchor.ts:94`
  - On a schema mismatch it exits 4 with remediation 'run the separately approved schema migration before bootstrapping or verifying this Anchor', but `allowSchemaMigration` has zero non-test callers — all four production Store.open sites omit it, so that migration cannot be run from any shipped surface.
  - *scenario:* The next CONTINUUM_SQLITE_SCHEMA_VERSION bump lands. The owner's v12 database then fails to open in the API, the worker, live-minds and journal-anchor alike with 'SQLite schema migration from version 12 requires explicit allowSchemaMigration authorization', and journal-anchor tells them to run a migration that does not exist as a command. Latent today only because live == current (12). Already disclosed in docs/AUDIT-2026-08-10-FULL-TREE-DOSSIER.md:370, which recommended wiring the option into t
  - *fix:* Add an explicit operator entry (e.g. `scripts/schema-migrate.ts` behind a --confirm-verified-recovery-baseline flag, mirroring the anchor bootstrap) that is the sole caller passing allowSchemaMigration, and make journal-anchor.ts's remediation name that exact command. Add a gate assertion that at least one non-test caller reaches every documented remediation.

---
