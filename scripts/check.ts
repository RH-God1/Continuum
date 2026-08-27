import { createHash } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  readlinkSync,
} from 'node:fs';

import { renderDesktopLauncher } from './lib/desktop-artifact.ts';
import { deriveGateBuildPlan } from './lib/gate-build-plan.ts';
import {
  computeAuthoritativeRootBinding,
  verifyBundleIdentity,
} from './lib/product-identity.ts';
import { resolveNestedPnpm } from './lib/nested-pnpm.ts';
import { requireNodeTestFiles } from './lib/test-inventory.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = resolve(projectRoot, '.agent-tmp');
const requestedMode = process.argv[2];
const artifactsOnly = requestedMode === '--artifacts-only';
const statusGeneration = requestedMode === '--status-generation';
if (
  process.argv.length > (requestedMode === undefined ? 2 : 3) ||
  (requestedMode !== undefined && !artifactsOnly && !statusGeneration)
) {
  console.error(
    JSON.stringify(
      {
        outcome: 'check_arguments_invalid',
        allowed: ['--artifacts-only', '--status-generation'],
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}

const scratchSnapshot = (): ReadonlyMap<string, string> => {
  const snapshot = new Map<string, string>();
  if (!existsSync(scratchRoot)) return snapshot;
  const pending: readonly [string, string][] = [['', scratchRoot]];
  const queue = [...pending];
  while (queue.length > 0) {
    const current = queue.pop();
    if (current === undefined) break;
    const [relativePath, absolutePath] = current;
    for (const entry of readdirSync(absolutePath, { withFileTypes: true })) {
      const entryRelative = relativePath.length === 0
        ? entry.name
        : `${relativePath}/${entry.name}`;
      const entryAbsolute = resolve(absolutePath, entry.name);
      const metadata = lstatSync(entryAbsolute);
      if (entry.isDirectory()) {
        snapshot.set(entryRelative, 'directory');
        queue.push([entryRelative, entryAbsolute]);
      } else if (entry.isSymbolicLink()) {
        snapshot.set(entryRelative, `symlink:${readlinkSync(entryAbsolute)}`);
      } else {
        snapshot.set(
          entryRelative,
          `file:${String(metadata.size)}:${String(metadata.mtimeMs)}`,
        );
      }
    }
  }
  return snapshot;
};

/**
 * P0 (Phase G2, DEFECT-02): a fresh clone has no `.agent-tmp/`. The gate's own
 * package suites create their task-parent directories under it and remove
 * only their own temp subtrees, so the residue snapshot saw four "added"
 * directories and failed closed on the very first run. Normalise the
 * environment BEFORE the snapshot — create the scratch root and exactly the
 * task-parent directories the suites use — and leave detection untouched:
 * any file or directory a run leaves behind inside them is still residue.
 */
const SCRATCH_TASK_PARENTS: readonly string[] = [
  'CONTINUUM-AGENCY-20260808',
  'CONTINUUM-STEP7',
  'CONTINUUM-STEP9',
  'CONTINUUM-TRUE-LANDING-20260813',
];
for (const parent of SCRATCH_TASK_PARENTS) {
  mkdirSync(resolve(scratchRoot, parent), { recursive: true });
}

const scratchBefore = scratchSnapshot();

const sourceFiles = (root: string): readonly string[] => {
  const files: string[] = [];
  if (!existsSync(root)) return files;
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = resolve(current, entry.name);
      if (entry.isDirectory()) pending.push(absolute);
      else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        files.push(absolute);
      }
    }
  }
  return files.sort();
};

const regularFiles = (root: string): readonly string[] => {
  const files: string[] = [];
  if (!existsSync(root)) return files;
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const absolute = resolve(current, entry.name);
      if (entry.isDirectory()) pending.push(absolute);
      else files.push(absolute);
    }
  }
  return files.sort();
};

const workspacePackageRoots = (): readonly string[] => {
  const roots: string[] = [];
  for (const parent of ['apps', 'packages']) {
    const parentRoot = resolve(projectRoot, parent);
    for (const entry of readdirSync(parentRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const current = resolve(parentRoot, entry.name);
      if (existsSync(resolve(current, 'package.json'))) roots.push(current);
    }
  }
  return roots.sort();
};

const NON_WORKSPACE_PRODUCT_DIRECTORIES = new Map<string, string>([
  ['apps/desktop', 'native launcher template and generated bundle contract'],
  ['apps/web', 'static browser client covered by root UI and API tests'],
  ['packages/demo-data', 'documentation-only demonstration data boundary'],
]);

const verifyWorkspaceScriptContracts = (): readonly string[] => {
  const issues: string[] = [];
  const roots = workspacePackageRoots();
  if (roots.length === 0) return ['workspace:no-package-manifests-discovered'];
  const discoveredProductDirectories = new Set<string>();
  for (const parent of ['apps', 'packages']) {
    const parentRoot = resolve(projectRoot, parent);
    for (const entry of readdirSync(parentRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const productPath = `${parent}/${entry.name}`;
      discoveredProductDirectories.add(productPath);
      const hasManifest = existsSync(
        resolve(projectRoot, productPath, 'package.json'),
      );
      if (!hasManifest && !NON_WORKSPACE_PRODUCT_DIRECTORIES.has(productPath)) {
        issues.push(`workspace:unreviewed-non-workspace-directory:${productPath}`);
      }
    }
  }
  for (const [productPath] of NON_WORKSPACE_PRODUCT_DIRECTORIES) {
    if (!discoveredProductDirectories.has(productPath)) {
      issues.push(`workspace:stale-non-workspace-declaration:${productPath}`);
    }
  }
  for (const packageRoot of roots) {
    const manifestPath = resolve(packageRoot, 'package.json');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
        string,
        unknown
      >;
    } catch (error) {
      issues.push(
        `workspace:invalid-manifest:${relative(projectRoot, manifestPath)}:${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    const scripts = parsed['scripts'];
    for (const required of ['build', 'typecheck', 'test']) {
      if (
        typeof scripts !== 'object' ||
        scripts === null ||
        Array.isArray(scripts) ||
        typeof (scripts as Record<string, unknown>)[required] !== 'string' ||
        (scripts as Record<string, string>)[required]?.trim() === ''
      ) {
        issues.push(
          `workspace:missing-${required}-script:${relative(projectRoot, manifestPath)}`,
        );
      }
    }
  }
  return issues.sort();
};

const compilerOutputStem = (path: string): string | null => {
  for (const suffix of ['.d.ts.map', '.js.map', '.d.ts', '.js']) {
    if (path.endsWith(suffix)) return path.slice(0, -suffix.length);
  }
  return null;
};

const verifyCompilerArtifacts = (
  allowedAuxiliaryArtifacts: ReadonlySet<string>,
): readonly string[] => {
  const issues: string[] = [];
  for (const packageRoot of workspacePackageRoots()) {
      if (!existsSync(resolve(packageRoot, 'tsconfig.build.json'))) {
        issues.push(
          `compiler:missing-build-config:${relative(projectRoot, packageRoot)}`,
        );
        continue;
      }
      const sources = sourceFiles(resolve(packageRoot, 'src'));
      const expected = new Map<string, number>();
      for (const source of sources) {
        const stem = relative(packageRoot, source).slice(0, -'.ts'.length);
        const sourceMtime = lstatSync(source).mtimeMs;
        for (const suffix of ['.js', '.js.map', '.d.ts', '.d.ts.map']) {
          expected.set(`${stem}${suffix}`, sourceMtime);
        }
      }
      const distRoot = resolve(packageRoot, 'dist');
      const allDistFiles: string[] = [];
      if (existsSync(distRoot)) {
        const pending = [distRoot];
        while (pending.length > 0) {
          const current = pending.pop();
          if (current === undefined) break;
          for (const output of readdirSync(current, { withFileTypes: true })) {
            const absolute = resolve(current, output.name);
            if (output.isDirectory()) pending.push(absolute);
            else if (output.isFile()) allDistFiles.push(absolute);
          }
        }
      }
      const seen = new Set<string>();
      for (const output of allDistFiles) {
        const outputRelative = relative(distRoot, output);
        if (compilerOutputStem(outputRelative) === null) {
          const projectRelative = relative(projectRoot, output);
          if (!allowedAuxiliaryArtifacts.has(projectRelative)) {
            issues.push(`unexpected:${projectRelative}`);
          }
          continue;
        }
        seen.add(outputRelative);
        const sourceMtime = expected.get(outputRelative);
        if (sourceMtime === undefined) {
          issues.push(`orphan:${relative(projectRoot, output)}`);
        } else if (lstatSync(output).mtimeMs < sourceMtime) {
          issues.push(`stale:${relative(projectRoot, output)}`);
        }
      }
      for (const expectedOutput of expected.keys()) {
        if (!seen.has(expectedOutput)) {
          issues.push(
            `missing:${relative(projectRoot, resolve(distRoot, expectedOutput))}`,
          );
        }
      }
  }
  return issues.sort();
};

const sha256File = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

const SECRET_BROKER_BUILD_MANIFEST =
  'apps/secret-broker/dist/install-manifest.json';
const SECRET_BROKER_INPUTS = [
  'apps/secret-broker/package.json',
  'apps/secret-broker/tsconfig.build.json',
  'apps/secret-broker/src/channel.ts',
  'apps/secret-broker/src/cli.ts',
  'apps/secret-broker/src/mcp-server.ts',
  'apps/secret-broker/native/SecretBroker.swift',
  'apps/secret-broker/native/KeychainACLManager.swift',
  'apps/secret-broker/launchd/com.continuum.secret-broker.plist.template',
] as const;
const SECRET_BROKER_ARTIFACTS = [
  'apps/secret-broker/dist/native/continuum-keychain-acl',
  'apps/secret-broker/dist/native/continuum-secret-broker',
  'apps/secret-broker/dist/src/channel.js',
  'apps/secret-broker/dist/src/cli.js',
  'apps/secret-broker/dist/src/mcp-server.js',
] as const;
const SECRET_BROKER_AUXILIARY_ARTIFACTS = new Set<string>([
  SECRET_BROKER_BUILD_MANIFEST,
  'apps/secret-broker/dist/native/continuum-keychain-acl',
  'apps/secret-broker/dist/native/continuum-secret-broker',
]);

const safeManifestPath = (path: string): string | null => {
  if (path.length === 0 || isAbsolute(path)) return null;
  const absolute = resolve(projectRoot, path);
  return absolute.startsWith(`${projectRoot}${sep}`) ? absolute : null;
};

const verifySecretBrokerBuildManifest = (): readonly string[] => {
  const issues: string[] = [];
  const manifestPath = resolve(projectRoot, SECRET_BROKER_BUILD_MANIFEST);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
      string,
      unknown
    >;
  } catch (error) {
    return [
      `secret-broker:manifest-unavailable:${error instanceof Error ? error.message : String(error)}`,
    ];
  }
  if (
    Object.keys(parsed).sort().join(',') !== 'artifacts,inputs,protocol' ||
    parsed['protocol'] !== 'continuum.secret-broker.build-manifest.v1'
  ) {
    issues.push('secret-broker:manifest-shape-or-protocol-invalid');
  }
  for (const [field, expectedPaths] of [
    ['inputs', SECRET_BROKER_INPUTS],
    ['artifacts', SECRET_BROKER_ARTIFACTS],
  ] as const) {
    const raw = parsed[field];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      issues.push(`secret-broker:manifest-${field}-invalid`);
      continue;
    }
    const entries = Object.entries(raw);
    if (
      JSON.stringify(entries.map(([path]) => path).sort()) !==
      JSON.stringify([...expectedPaths].sort())
    ) {
      issues.push(`secret-broker:manifest-${field}-set-mismatch`);
    }
    for (const [path, digest] of entries) {
      const absolute = safeManifestPath(path);
      if (
        absolute === null ||
        typeof digest !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(digest)
      ) {
        issues.push(`secret-broker:manifest-entry-invalid:${field}:${path}`);
        continue;
      }
      try {
        const state = lstatSync(absolute);
        if (state.isSymbolicLink() || !state.isFile()) {
          issues.push(`secret-broker:manifest-file-type-invalid:${path}`);
        } else if (sha256File(absolute) !== digest) {
          issues.push(`secret-broker:manifest-digest-mismatch:${path}`);
        }
      } catch {
        issues.push(`secret-broker:manifest-file-missing:${path}`);
      }
    }
  }
  return issues.sort();
};

const DESKTOP_DIST_ROOT = resolve(projectRoot, 'apps/desktop/dist');
const DESKTOP_ARTIFACTS = [
  'Continuum.app/Contents/Info.plist',
  'Continuum.app/Contents/MacOS/Continuum',
  'Continuum.app/Contents/PkgInfo',
  'Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
] as const;

const verifyDesktopArtifacts = (): readonly string[] => {
  const issues: string[] = [];
  const actual = regularFiles(DESKTOP_DIST_ROOT).map((path) =>
    relative(DESKTOP_DIST_ROOT, path),
  );
  if (
    JSON.stringify(actual) !== JSON.stringify([...DESKTOP_ARTIFACTS].sort())
  ) {
    issues.push('desktop:artifact-set-mismatch');
  }
  for (const path of DESKTOP_ARTIFACTS) {
    const absolute = resolve(DESKTOP_DIST_ROOT, path);
    try {
      const state = lstatSync(absolute);
      if (state.isSymbolicLink() || !state.isFile()) {
        issues.push(`desktop:artifact-file-type-invalid:${path}`);
      }
    } catch {
      issues.push(`desktop:artifact-missing:${path}`);
    }
  }
  const launcher = resolve(
    DESKTOP_DIST_ROOT,
    'Continuum.app/Contents/MacOS/Continuum',
  );
  try {
    const template = readFileSync(
      resolve(projectRoot, 'apps/desktop/launcher-template.zsh'),
      'utf8',
    );
    if (
      readFileSync(launcher, 'utf8') !==
      renderDesktopLauncher(
        template,
        projectRoot,
        computeAuthoritativeRootBinding(projectRoot).sha256,
      )
    ) {
      issues.push('desktop:launcher-template-drift');
    }
    if ((lstatSync(launcher).mode & 0o777) !== 0o755) {
      issues.push('desktop:launcher-mode-mismatch');
    }
  } catch (error) {
    issues.push(
      `desktop:launcher-comparison-failed:${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    verifyBundleIdentity({
      authoritativeRoot: projectRoot,
      bundlePath: resolve(DESKTOP_DIST_ROOT, 'Continuum.app'),
      bundleRole: 'build_evidence',
    });
  } catch (error) {
    issues.push(
      `desktop:build-identity-invalid:${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    if (
      readFileSync(
        resolve(DESKTOP_DIST_ROOT, 'Continuum.app/Contents/PkgInfo'),
        'utf8',
      ) !== 'APPL????'
    ) {
      issues.push('desktop:pkginfo-drift');
    }
  } catch {
    issues.push('desktop:pkginfo-unavailable');
  }
  const plist = resolve(
    DESKTOP_DIST_ROOT,
    'Continuum.app/Contents/Info.plist',
  );
  const plistCheck = spawnSync(
    '/usr/bin/plutil',
    ['-lint', plist],
    { encoding: 'utf8', shell: false },
  );
  if (plistCheck.error !== undefined || plistCheck.status !== 0) {
    issues.push('desktop:info-plist-invalid');
  }
  const identifier = spawnSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist],
    { encoding: 'utf8', shell: false },
  );
  if (
    identifier.error !== undefined ||
    identifier.status !== 0 ||
    identifier.stdout.trim() !== 'app.continuum.desktop-launcher'
  ) {
    issues.push('desktop:bundle-identifier-invalid');
  }
  return issues.sort();
};

const distRoots = (): readonly string[] => {
  const roots: string[] = [];
  const pending = [resolve(projectRoot, 'apps'), resolve(projectRoot, 'packages')];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || !existsSync(current)) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue;
      const absolute = resolve(current, entry.name);
      if (entry.name === 'dist') roots.push(absolute);
      else pending.push(absolute);
    }
  }
  return roots.sort();
};

const verifyArtifactContracts = (): readonly string[] => {
  const issues = [
    ...verifySecretBrokerBuildManifest(),
    // In a linked worktree the desktop bundle is structurally non-producible
    // (announced machine-readably above), so its artifact contract has no
    // subject; every other artifact contract still applies in full.
    ...(gateBuildPlan.desktopBuildEvidence === 'executed'
      ? verifyDesktopArtifacts()
      : []),
    ...verifyCompilerArtifacts(SECRET_BROKER_AUXILIARY_ARTIFACTS),
  ];
  const contractedDistRoots = new Set<string>([
    DESKTOP_DIST_ROOT,
    ...workspacePackageRoots().map((root) => resolve(root, 'dist')),
  ]);
  for (const distRoot of distRoots()) {
    if (!contractedDistRoots.has(distRoot)) {
      issues.push(`artifact:uncontracted-dist-root:${relative(projectRoot, distRoot)}`);
    }
  }
  return [...new Set(issues)].sort();
};

const artifactSnapshot = (): ReadonlyMap<string, string> => {
  const snapshot = new Map<string, string>();
  for (const root of distRoots()) {
    for (const path of regularFiles(root)) {
      const state = lstatSync(path);
      snapshot.set(
        relative(projectRoot, path),
        `${sha256File(path)}:${String(state.mode & 0o777)}`,
      );
    }
  }
  return snapshot;
};

const compareArtifactSnapshots = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): readonly string[] => [
  ...[...after.entries()]
    .filter(([path, value]) => before.get(path) !== value)
    .map(([path]) => `artifact-mutated-during-validation:${path}`),
  ...[...before.keys()]
    .filter((path) => !after.has(path))
    .map((path) => `artifact-removed-during-validation:${path}`),
];
let rootTests: readonly string[];
try {
  rootTests = requireNodeTestFiles(resolve(projectRoot, 'tests'));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
type CheckStep = readonly [string, readonly string[]];

// Build the whole dependency graph before any consumer is allowed to resolve
// workspace package exports. Every package intentionally exports `dist/`, so
// typechecking or testing first would consume missing or stale compiler output
// and misdiagnose a build-state problem as a source defect.
// Desktop build evidence is bound to a root that owns its .git directory;
// a linked worktree structurally cannot produce it (see lib/gate-build-plan).
const gateBuildPlan = deriveGateBuildPlan(projectRoot);
if (gateBuildPlan.desktopBuildEvidence === 'skipped_linked_worktree') {
  console.log(
    JSON.stringify(
      {
        outcome: 'desktop_build_evidence_not_producible_in_linked_worktree',
        desktopBuildEvidence: gateBuildPlan.desktopBuildEvidence,
        reason:
          'authoritative-root binding requires the root to own its .git directory; builder coverage runs in the git-initialized fixture repositories of tests/desktop-launcher.test.ts',
      },
      null,
      2,
    ),
  );
}

const buildChecks: readonly CheckStep[] = [
  ['node', ['scripts/verify-project-structure.ts']],
  ['node', ['scripts/generate-file-registry.ts', '--check']],
  ['node', ['scripts/verify-recovery-assets.ts']],
  ['node', ['scripts/verify-repository-boundary.ts']],
  ['pnpm', ['install', '--frozen-lockfile', '--offline', '--ignore-scripts']],
  ...gateBuildPlan.buildSteps,
];

const validationChecks: readonly CheckStep[] = [
  ['pnpm', ['-r', '--workspace-concurrency=1', 'typecheck']],
  // `pnpm -r` only visits workspace members, so scripts/ and tests/ were
  // typechecked by nothing: 28 of 214 tracked .ts files, including every gate
  // script, the builder that stamps the shipped launcher, and the only file
  // that spends real money. They held 13 real strict-mode errors under a green
  // 747-test gate. This step is what makes that impossible to repeat.
  ['pnpm', ['run', 'typecheck:tools']],
  ['pnpm', ['-r', '--workspace-concurrency=1', 'test']],
  // Cross-workspace and frozen-evidence tests run after all source tests. A
  // deliberately stale review packet may fail this phase, but it can no
  // longer prevent the API/worker/compiler artifacts from being produced.
  ['node', ['--test', ...rootTests]],
  // The capability doc claims to be a projection of the registry; this is
  // what makes that claim true rather than aspirational.
  ['node', ['scripts/generate-capability-docs.ts', '--check']],
  // STATUS generation invokes this same gate in a fixed-point mode and then
  // writes fresh metadata. Ordinary checks must reject a stale projection.
  ...(statusGeneration
    ? []
    : ([['node', ['scripts/generate-status.ts', '--check-metadata']]] as const)),
  // Last, because it needs every dist/ above: the suites run in-process
  // against ':memory:', so nothing before this point proves a real
  // file-backed database survives a stop and restart, that an effect lands
  // on a real disk, or that the worker can attach to the same files. Its
  // first run falsified a documented claim about concurrent openers, which
  // is the argument for keeping it in the gate rather than beside it.
  ['node', ['scripts/operational-smoke.ts']],
  // Reporting only, and deliberately last. Nothing in this gate had ever
  // looked at the app the owner actually double-clicks — only the build
  // evidence under apps/desktop/dist. This prints the installed launcher's
  // disposition and always exits 0: the installed copy is the owner's machine
  // state, and a check that reddens because the worktree moved on after an
  // install would be permanently red, and a permanently red check is unread.
  ['node', ['scripts/verify-installed-launcher.ts']],
];

const nestedPnpm = resolveNestedPnpm(process.env, process.execPath);

const runChecks = (checks: readonly CheckStep[]): void => {
  for (const [command, args] of checks) {
    // 'pnpm' steps must not bet on a global pnpm (see lib/nested-pnpm.ts);
    // 'node' steps reuse the exact binary already running this gate.
    const [argv0, argv]: readonly [string, readonly string[]] =
      command === 'pnpm'
        ? [nestedPnpm.command, [...nestedPnpm.leadingArgs, ...args]]
        : command === 'node'
          ? [process.execPath, args]
          : [command, args];
    const result = spawnSync(argv0, [...argv], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: 'inherit',
      shell: false
    });
    if (result.error !== undefined) {
      // A spawn error has no exit status; reporting nothing here is how the
      // gate once died silently. A check that cannot run is a failing check.
      console.error(
        JSON.stringify(
          {
            outcome: 'check_step_could_not_run',
            step: [command, ...args].join(' '),
            resolvedCommand: [argv0, ...argv].join(' '),
            pnpmResolution: nestedPnpm.source,
            error: result.error.message
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      break;
    }
    if (result.status !== 0) {
      console.error(
        JSON.stringify(
          {
            outcome: 'check_step_failed',
            step: [command, ...args].join(' '),
            exitCode: result.status,
            signal: result.signal ?? null
          },
          null,
          2
        )
      );
      process.exitCode = result.status ?? 1;
      break;
    }
  }
};

const workspaceContractIssues = verifyWorkspaceScriptContracts();
if (workspaceContractIssues.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'check_workspace_contract_failed',
        issues: workspaceContractIssues,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}

let artifactsAfterBuild: ReadonlyMap<string, string> | null = null;
if ((process.exitCode ?? 0) === 0 && !artifactsOnly) {
  runChecks(buildChecks);
}
if ((process.exitCode ?? 0) === 0) {
  const artifactIssues = verifyArtifactContracts();
  if (artifactIssues.length > 0) {
    console.error(
      JSON.stringify(
        {
          outcome: 'check_compiler_artifact_drift',
          phase: 'after_build',
          issues: artifactIssues,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  } else {
    artifactsAfterBuild = artifactSnapshot();
  }
}
if ((process.exitCode ?? 0) === 0 && !artifactsOnly) {
  runChecks(validationChecks);
}

const scratchAfter = scratchSnapshot();
const scratchChanges = [
  ...[...scratchAfter.entries()]
    .filter(([path, value]) => scratchBefore.get(path) !== value)
    .map(([path]) => `added_or_changed:${path}`),
  ...[...scratchBefore.keys()]
    .filter((path) => !scratchAfter.has(path))
    .map((path) => `removed:${path}`),
].sort();
if (scratchChanges.length > 0) {
  console.error(
    JSON.stringify(
      {
        outcome: 'check_scratch_residue_detected',
        changes: scratchChanges.slice(0, 100),
        omittedChanges: Math.max(0, scratchChanges.length - 100),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}

if ((process.exitCode ?? 0) === 0 && !artifactsOnly) {
  const artifactIssues = [
    ...verifyArtifactContracts(),
    ...(artifactsAfterBuild === null
      ? ['artifact:post-build-snapshot-missing']
      : compareArtifactSnapshots(artifactsAfterBuild, artifactSnapshot())),
  ];
  if (artifactIssues.length > 0) {
    console.error(
      JSON.stringify(
        {
          outcome: 'check_compiler_artifact_drift',
          phase: 'after_validation',
          issues: artifactIssues,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

if ((process.exitCode ?? 0) === 0 && artifactsOnly) {
  console.log(
    JSON.stringify(
      {
        outcome: 'artifact_contracts_passed',
        workspacePackages: workspacePackageRoots().length,
        distRoots: distRoots().length,
        artifactFiles: artifactSnapshot().size,
      },
      null,
      2,
    ),
  );
}

if ((process.exitCode ?? 0) === 0 && !artifactsOnly) {
  // Machine-readable gate receipt: consumers must not infer desktop-build
  // coverage from a green exit code alone (owner control, 2026-08-25). The
  // canonical RC gate must show desktopBuildEvidence: "executed".
  console.log(
    JSON.stringify(
      {
        outcome: 'check_passed',
        desktopBuildEvidence: gateBuildPlan.desktopBuildEvidence,
      },
      null,
      2,
    ),
  );
}
