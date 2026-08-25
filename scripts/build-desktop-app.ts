/**
 * Assemble the Continuum desktop launcher bundle (`Continuum.app`).
 *
 * The bundle is a thin launcher over the existing local product: it points at
 * the canonical repository (never a copy — a copied tree would fork the
 * authoritative SQLite pair) and contains no secrets. Everything the launcher
 * needs at runtime beyond the repository path is read fresh from
 * `data/live/live-identity.json`, so identity changes need no rebuild.
 *
 * Usage:
 *   node scripts/build-desktop-app.ts
 *     [--project-root <abs>] [--out <dir>] [--install <dir>] [--template <file>]
 *     [--migration-recovery-point <abs>]
 *
 * `--install` copies the built bundle to `<dir>/Continuum.app`. An existing
 * bundle at either destination is replaced only after its full Build Identity
 * verifies. The one-time legacy migration requires an explicit verified
 * recovery-point path; a matching Bundle Identifier alone is never trust.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  DESKTOP_PROJECT_ROOT_PLACEHOLDER,
  renderDesktopLauncher,
} from './lib/desktop-artifact.ts';
import {
  computeAuthoritativeRootBinding,
  createBuildIdentityRecord,
  ProductIdentityError,
  renderBuildIdentityRecord,
  verifyStaleBuildEvidencePayload,
  verifyBundleIdentity,
  type ContinuumBuildIdentityV1,
  type BundleRole,
} from './lib/product-identity.ts';

const BUNDLE_IDENTIFIER = 'app.continuum.desktop-launcher';
const BUNDLE_NAME = 'Continuum.app';
const PLACEHOLDER = DESKTOP_PROJECT_ROOT_PLACEHOLDER;
const LEGACY_BUNDLE_DIRECTORIES = new Set([
  '',
  'Contents',
  'Contents/MacOS',
]);
const LEGACY_BUNDLE_FILES = new Set([
  'Contents/Info.plist',
  'Contents/MacOS/Continuum',
  'Contents/PkgInfo',
]);

const scriptRepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const argumentValue = (flag: string): string | undefined => {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    return fail(`${flag} requires a value`);
  }
  return value;
};

// Annotated on the binding, not just the arrow: control-flow analysis only
// treats a call as unreachable-after when the *variable* is typed `=> never`.
// Without this, every `if (x === undefined) fail(...)` left x possibly-undefined
// below the guard — which is why this file typechecked nowhere and still shipped
// two possibly-undefined reads in the launcher stamper.
const fail: (problem: string, extra?: Record<string, unknown>) => never = (
  problem: string,
  extra?: Record<string, unknown>,
): never => {
  console.error(
    JSON.stringify({ outcome: 'desktop_build_failed', problem, ...extra }, null, 2),
  );
  process.exit(1);
};

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>CFBundleDevelopmentRegion</key>
\t<string>zh-Hans</string>
\t<key>CFBundleDisplayName</key>
\t<string>Continuum</string>
\t<key>CFBundleExecutable</key>
\t<string>Continuum</string>
\t<key>CFBundleIdentifier</key>
\t<string>${BUNDLE_IDENTIFIER}</string>
\t<key>CFBundleInfoDictionaryVersion</key>
\t<string>6.0</string>
\t<key>CFBundleName</key>
\t<string>Continuum</string>
\t<key>CFBundlePackageType</key>
\t<string>APPL</string>
\t<key>CFBundleShortVersionString</key>
\t<string>0.1.0</string>
\t<key>CFBundleVersion</key>
\t<string>0.1.0</string>
\t<key>LSApplicationCategoryType</key>
\t<string>public.app-category.productivity</string>
\t<key>LSMinimumSystemVersion</key>
\t<string>12.0</string>
\t<key>LSUIElement</key>
\t<true/>
\t<key>NSHighResolutionCapable</key>
\t<true/>
</dict>
</plist>
`;

interface IdentitySummary {
  readonly workspaceId: string;
  readonly apiPort: number;
  readonly identityPath: string;
  readonly identitySource: 'default' | 'override';
}

/**
 * Second instance of the Erratum §2 pattern (after the API data-dir/port
 * override): a dev worktree deliberately has no data/live, so the gate's
 * build step accepts an explicit identity-record override. The override is
 * meant only for per-invocation use by the dev gate runner with a
 * self-declaring dev fixture; the RC/canonical build must run with the
 * default path, and the receipt records which one was used so that claim is
 * checkable (W4.3 requires identitySource === 'default').
 */
const requireIdentity = (projectRoot: string): IdentitySummary => {
  const overridePath = process.env['CONTINUUM_LIVE_IDENTITY_PATH'];
  const identitySource: IdentitySummary['identitySource'] =
    overridePath !== undefined && overridePath !== '' ? 'override' : 'default';
  const identityPath =
    identitySource === 'override'
      ? resolve(overridePath as string)
      : join(projectRoot, 'data/live/live-identity.json');
  if (!existsSync(identityPath)) {
    return fail('live identity record is missing', {
      identityPath,
      identitySource,
    });
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(readFileSync(identityPath, 'utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return fail('live identity record is not valid JSON', { identityPath });
  }
  for (const field of [
    'databasePath',
    'journalAnchorPath',
    'operatorUserId',
    'liveWorkspaceId',
  ]) {
    if (typeof parsed[field] !== 'string' || parsed[field] === '') {
      return fail(`live identity record is missing string field ${field}`, {
        identityPath,
      });
    }
  }
  const portRaw = parsed['apiPort'];
  const apiPort =
    typeof portRaw === 'number' && Number.isInteger(portRaw)
      ? portRaw
      : typeof portRaw === 'string' && /^[0-9]+$/u.test(portRaw)
        ? Number(portRaw)
        : 8787;
  if (apiPort < 1 || apiPort > 65_535) {
    return fail('live identity apiPort is out of range', { apiPort });
  }
  return Object.freeze({
    workspaceId: parsed['liveWorkspaceId'] as string,
    apiPort,
    identityPath,
    identitySource,
  });
};

const apiTypeScriptSources = (sourceRoot: string): readonly string[] => {
  const rootState = lstatSync(sourceRoot, { throwIfNoEntry: false });
  if (rootState === undefined) {
    return fail('API source tree is missing', { sourceRoot });
  }
  if (rootState.isSymbolicLink()) {
    return fail('API source tree is a symbolic link; refusing to follow it', {
      sourceRoot,
    });
  }
  if (!rootState.isDirectory()) {
    return fail('API source tree is not a directory', { sourceRoot });
  }
  const sources: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        fail('API source tree contains a symbolic link; refusing to follow it', {
          path,
        });
      }
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        sources.push(path);
      }
    }
  };
  visit(sourceRoot);
  return sources.sort();
};

/**
 * A desktop bundle is only useful when its API entry already exists and is at
 * least as fresh as every TypeScript source that feeds it. This gate runs
 * before `removeIfOurs`, so a failed precondition cannot destroy a previously
 * usable bundle or create a new bundle that is guaranteed not to start.
 */
const requireFreshApiBuild = (projectRoot: string): string => {
  const apiMain = join(projectRoot, 'apps/api/dist/src/main.js');
  const apiMainState = lstatSync(apiMain, { throwIfNoEntry: false });
  if (apiMainState === undefined) {
    return fail('API main is missing; build the API before the desktop bundle', {
      apiMain,
    });
  }
  if (apiMainState.isSymbolicLink() || !apiMainState.isFile()) {
    return fail('API main must be a regular non-symbolic-link file', { apiMain });
  }
  const sourceRoot = join(projectRoot, 'apps/api/src');
  const newerSources = apiTypeScriptSources(sourceRoot).filter((source) => {
    const state = lstatSync(source, { throwIfNoEntry: false });
    return state !== undefined && state.mtimeMs > apiMainState.mtimeMs;
  });
  if (newerSources.length > 0) {
    return fail('API source is newer than the API dist; rebuild before bundling', {
      apiMain,
      newerSources,
    });
  }
  return apiMain;
};

const hasOwnedBundleIdentifier = (bundlePath: string): boolean => {
  const bundleState = lstatSync(bundlePath, { throwIfNoEntry: false });
  if (bundleState === undefined) return false;
  if (bundleState.isSymbolicLink()) {
    return fail('destination bundle is a symbolic link; refusing to follow it', {
      destination: bundlePath,
    });
  }
  if (!bundleState.isDirectory()) return false;
  const contentsPath = join(bundlePath, 'Contents');
  const contentsState = lstatSync(contentsPath, { throwIfNoEntry: false });
  if (contentsState?.isSymbolicLink() === true) {
    return fail('destination bundle Contents is a symbolic link; refusing to follow it', {
      destination: contentsPath,
    });
  }
  const plistPath = join(bundlePath, 'Contents/Info.plist');
  const plistState = lstatSync(plistPath, { throwIfNoEntry: false });
  if (plistState === undefined) return false;
  if (plistState.isSymbolicLink()) {
    return fail('destination Info.plist is a symbolic link; refusing to follow it', {
      destination: plistPath,
    });
  }
  if (!plistState.isFile()) return false;
  const identifier = spawnSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plistPath],
    { encoding: 'utf8' },
  );
  if (identifier.error !== undefined || identifier.status !== 0) return false;
  return identifier.stdout.trim() === BUNDLE_IDENTIFIER;
};

interface LegacyBundleObject {
  readonly path: string;
  readonly type: 'directory' | 'file';
  readonly mode: number;
  readonly size?: number;
  readonly sha256?: string;
}

const legacyBundleObjects = (bundlePath: string): readonly LegacyBundleObject[] => {
  const discovered: LegacyBundleObject[] = [];
  const visit = (absolutePath: string, relativePath: string): void => {
    const state = lstatSync(absolutePath, { throwIfNoEntry: false });
    if (state === undefined || state.isSymbolicLink()) {
      return fail('legacy Bundle object set contains a missing or linked object', {
        relativePath,
      });
    }
    if (state.isDirectory()) {
      if (!LEGACY_BUNDLE_DIRECTORIES.has(relativePath)) {
        return fail('legacy Bundle object set contains an unregistered directory', {
          relativePath,
        });
      }
      discovered.push({
        path: relativePath,
        type: 'directory',
        mode: state.mode & 0o777,
      });
      for (const name of readdirSync(absolutePath).sort((left, right) =>
        Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8')),
      )) {
        visit(join(absolutePath, name), relativePath === '' ? name : `${relativePath}/${name}`);
      }
      return;
    }
    if (!state.isFile() || state.nlink > 1 || !LEGACY_BUNDLE_FILES.has(relativePath)) {
      return fail('legacy Bundle object set contains an unregistered or linked file', {
        relativePath,
      });
    }
    discovered.push({
      path: relativePath,
      type: 'file',
      mode: state.mode & 0o777,
      size: state.size,
      sha256: createHash('sha256').update(readFileSync(absolutePath)).digest('hex'),
    });
  };
  visit(bundlePath, '');
  if (
    discovered.filter((entry) => entry.type === 'directory').length !==
      LEGACY_BUNDLE_DIRECTORIES.size ||
    discovered.filter((entry) => entry.type === 'file').length !==
      LEGACY_BUNDLE_FILES.size
  ) {
    return fail('legacy Bundle object set is incomplete');
  }
  return discovered;
};

const requireLegacyBundleMatchesRecoverySnapshot = (
  bundlePath: string,
  snapshotBundlePath: string,
): void => {
  const current = legacyBundleObjects(bundlePath);
  const snapshot = legacyBundleObjects(snapshotBundlePath);
  if (JSON.stringify(current) !== JSON.stringify(snapshot)) {
    return fail('legacy Bundle does not match its verified recovery snapshot', {
      destination: bundlePath,
    });
  }
};

const requireNoFollowRecoveryPath = (
  recoveryPointPath: string,
  relativePath: string,
  expectedType: 'directory' | 'file',
): string => {
  const segments = relativePath.split('/');
  if (
    isAbsolute(relativePath) ||
    segments.some(
      (segment) => segment === '' || segment === '.' || segment === '..',
    )
  ) {
    return fail('internal recovery path must be a fixed relative path', {
      relativePath,
    });
  }

  let currentPath = recoveryPointPath;
  for (const [index, segment] of segments.entries()) {
    currentPath = join(currentPath, segment);
    const state = lstatSync(currentPath, { throwIfNoEntry: false });
    if (state === undefined || state.isSymbolicLink()) {
      return fail('migration recovery point requires a non-symbolic-link recovery path', {
        relativePath,
      });
    }
    const isFinal = index === segments.length - 1;
    if ((!isFinal || expectedType === 'directory') && !state.isDirectory()) {
      return fail('migration recovery point has an invalid recovery directory', {
        relativePath,
      });
    }
    if (isFinal && expectedType === 'file' && !state.isFile()) {
      return fail('migration recovery point has an invalid recovery file', {
        relativePath,
      });
    }
  }
  return currentPath;
};

const requireMigrationRecoveryPoint = (
  recoveryPointPath: string,
  projectRoot: string,
  legacyBundlePath: string,
): string => {
  if (!isAbsolute(recoveryPointPath)) {
    return fail('--migration-recovery-point must be absolute', {
      recoveryPointPath,
    });
  }
  const state = lstatSync(recoveryPointPath, { throwIfNoEntry: false });
  if (state === undefined || state.isSymbolicLink() || !state.isDirectory()) {
    return fail('migration recovery point must be a non-symbolic-link directory', {
      recoveryPointPath,
    });
  }
  if (realpathSync(recoveryPointPath) !== recoveryPointPath) {
    return fail('migration recovery point must be a canonical path', {
      recoveryPointPath,
    });
  }
  const receiptPath = requireNoFollowRecoveryPath(
    recoveryPointPath,
    'manifest/FINAL_RECEIPT.json',
    'file',
  );
  let receipt: Record<string, unknown>;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return fail('migration recovery receipt is not valid JSON', { receiptPath });
  }
  if (
    receipt['protocol'] !== 'continuum.reversibility-point.v1' ||
    receipt['reversibilityStatus'] !== 'VERIFIED' ||
    receipt['conformance'] !== 'NON_CONFORMING' ||
    receipt['eligibleAsCleanBaseline'] !== false ||
    receipt['cloneManifestVerified'] !== true ||
    receipt['authorityPairVerification'] !== 'VERIFIED' ||
    receipt['authorityPairVerificationScope'] !==
      'BYTE_EXACT_MATCHED_ARTIFACT_RESTORE' ||
    receipt['authorityRuntimeIntegrity'] !==
      'KNOWN_NON_CONFORMING_FAIL_CLOSED' ||
    receipt['sourceRoot'] !== projectRoot ||
    receipt['exactBackupPath'] !== recoveryPointPath ||
    receipt['snapshotProject'] !== 'snapshot/project' ||
    receipt['snapshotDesktop'] !== 'snapshot/desktop/Continuum.app' ||
    typeof receipt['projectManifestSha256'] !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(receipt['projectManifestSha256']) ||
    typeof receipt['compositeSha256'] !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(receipt['compositeSha256'])
  ) {
    return fail('migration recovery receipt does not bind this authoritative root', {
      receiptPath,
    });
  }
  const projectSnapshotPath = requireNoFollowRecoveryPath(
    recoveryPointPath,
    'snapshot/project',
    'directory',
  );
  requireNoFollowRecoveryPath(
    recoveryPointPath,
    'snapshot/desktop/Continuum.app',
    'directory',
  );
  const snapshotBundlePath = requireNoFollowRecoveryPath(
    recoveryPointPath,
    'snapshot/project/apps/desktop/dist/Continuum.app',
    'directory',
  );
  const projectManifestPath = requireNoFollowRecoveryPath(
    recoveryPointPath,
    'manifest/snapshot-project.mtree',
    'file',
  );
  if (
    createHash('sha256').update(readFileSync(projectManifestPath)).digest('hex') !==
      receipt['projectManifestSha256']
  ) {
    return fail('migration recovery project manifest digest is invalid', {
      projectManifestPath,
    });
  }
  // This fixed invocation is deliberately physical and read-only. `-e` would
  // hide extra objects, while `-u` and `-U` would mutate the recovery snapshot;
  // none may ever enter migration verification.
  const mtreeArguments = [
    '-P',
    '-f',
    projectManifestPath,
    '-p',
    projectSnapshotPath,
  ];
  const prohibitedMtreeArguments = new Set(['-e', '-u', '-U']);
  if (mtreeArguments.some((argument) => prohibitedMtreeArguments.has(argument))) {
    return fail('unsafe internal mtree verification arguments');
  }
  const snapshotVerification = spawnSync(
    '/usr/sbin/mtree',
    mtreeArguments,
    {
      encoding: 'utf8',
      env: {
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        LANG: 'C',
        LC_ALL: 'C',
      },
    },
  );
  if (
    snapshotVerification.error !== undefined ||
    snapshotVerification.status !== 0 ||
    snapshotVerification.stdout !== '' ||
    snapshotVerification.stderr !== ''
  ) {
    return fail(
      'migration recovery snapshot does not match its registered manifest',
      {
        projectSnapshotPath,
        mtreeStatus: snapshotVerification.status,
      },
    );
  }
  requireLegacyBundleMatchesRecoverySnapshot(
    legacyBundlePath,
    snapshotBundlePath,
  );
  return receipt['compositeSha256'];
};

const requireReplaceableDestination = (
  bundlePath: string,
  projectRoot: string,
  bundleRole: BundleRole,
  migrationRecoveryPoint: string | null,
  migratedQuarantinedBundles: string[],
  staleBuildEvidenceBundles: string[],
): boolean => {
  const state = lstatSync(bundlePath, { throwIfNoEntry: false });
  if (state === undefined) return false;
  if (state.isSymbolicLink()) {
    return fail('destination bundle is a symbolic link; refusing to follow it', {
      destination: bundlePath,
    });
  }
  if (!hasOwnedBundleIdentifier(bundlePath)) {
    return fail(
      'destination already contains something that is not a Continuum launcher bundle; refusing to replace it',
      { destination: bundlePath },
    );
  }
  try {
    verifyBundleIdentity({
      authoritativeRoot: projectRoot,
      bundlePath,
      bundleRole,
      ...(bundleRole === 'build_evidence'
        ? { registeredBuildEvidenceBundlePath: bundlePath }
        : { registeredInstalledBundlePath: bundlePath }),
    });
  } catch (error) {
    const exactManagedBuildEvidenceTarget =
      bundleRole === 'build_evidence' &&
      bundlePath === join(projectRoot, 'apps/desktop/dist/Continuum.app');
    if (
      exactManagedBuildEvidenceTarget &&
      error instanceof ProductIdentityError &&
      (error.code === 'SOURCE_COMMIT_DRIFT' ||
        error.code === 'SOURCE_WORKTREE_DRIFT' ||
        error.code === 'BUILD_INPUT_MANIFEST_DRIFT' ||
        error.code === 'ROOT_BINDING_MISMATCH')
    ) {
      // A stale target is replaceable only when its old payload still verifies
      // against its canonical Record. A trusted launcher-template change is
      // observed first as ROOT_BINDING_MISMATCH; the second verifier rechecks
      // the Record's root binding, embedded assignments, exact object set, and
      // output bytes before ignoring only current source/input freshness. Thus
      // template/source drift can never hide payload or Record tampering.
      try {
        verifyStaleBuildEvidencePayload({
          authoritativeRoot: projectRoot,
          bundlePath,
        });
      } catch (recordedPayloadError) {
        return fail('destination Continuum bundle is quarantined', {
          destination: bundlePath,
          identityError:
            recordedPayloadError instanceof Error
              ? recordedPayloadError.message
              : String(recordedPayloadError),
        });
      }
      staleBuildEvidenceBundles.push(bundlePath);
      return true;
    }

    const identityRecordPath = join(
      bundlePath,
      'Contents/Resources/ContinuumBuildIdentity.json',
    );
    const identityRecordState = lstatSync(identityRecordPath, {
      throwIfNoEntry: false,
    });
    const isLegacyWithoutRecord = identityRecordState === undefined;
    if (
      migrationRecoveryPoint === null ||
      !exactManagedBuildEvidenceTarget ||
      !isLegacyWithoutRecord
    ) {
      return fail(
        isLegacyWithoutRecord
          ? 'destination Continuum bundle is quarantined; explicit verified recovery-point migration is required for the exact managed build-evidence target'
          : 'destination Continuum bundle is quarantined',
        {
          destination: bundlePath,
          identityError: error instanceof Error ? error.message : String(error),
        },
      );
    }
    requireMigrationRecoveryPoint(
      migrationRecoveryPoint,
      projectRoot,
      bundlePath,
    );
    migratedQuarantinedBundles.push(bundlePath);
  }
  return true;
};

const requireCanonicalDirectory = (
  directory: string,
  label: string,
  create: boolean,
): void => {
  if (create) mkdirSync(directory, { recursive: true });
  const state = lstatSync(directory, { throwIfNoEntry: false });
  if (state === undefined) return fail(`${label} directory does not exist`, { directory });
  if (state.isSymbolicLink()) {
    return fail(`${label} directory is a symbolic link; refusing to follow it`, {
      directory,
    });
  }
  if (!state.isDirectory()) {
    return fail(`${label} path is not a directory`, { directory });
  }
  if (realpathSync(directory) !== directory) {
    return fail(`${label} directory is not a canonical path`, { directory });
  }
};

/**
 * Publish a fully validated sibling bundle. If a previous owned bundle exists,
 * move it to a unique rollback directory first and restore it on any rename
 * failure. The old generated bundle is removed only after the new one is live.
 */
const publishPreparedBundle = (
  preparedBundle: string,
  destination: string,
  replaceExisting: boolean,
  warnings: string[],
): void => {
  let rollbackRoot: string | null = null;
  let rollbackBundle: string | null = null;
  try {
    if (replaceExisting) {
      rollbackRoot = mkdtempSync(
        join(dirname(destination), '.continuum-desktop-rollback-'),
      );
      rollbackBundle = join(rollbackRoot, BUNDLE_NAME);
      renameSync(destination, rollbackBundle);
    }
    renameSync(preparedBundle, destination);
  } catch (error) {
    if (
      rollbackBundle !== null &&
      existsSync(rollbackBundle) &&
      !existsSync(destination)
    ) {
      renameSync(rollbackBundle, destination);
    }
    if (
      rollbackRoot !== null &&
      existsSync(rollbackRoot) &&
      (rollbackBundle === null || !existsSync(rollbackBundle))
    ) {
      rmSync(rollbackRoot, { recursive: true, force: true });
    }
    if (rollbackBundle !== null && existsSync(rollbackBundle)) {
      throw new Error(
        `bundle publication failed and the prior bundle was preserved at ${rollbackBundle}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    throw error;
  }
  if (rollbackRoot !== null) {
    try {
      rmSync(rollbackRoot, { recursive: true });
    } catch (error) {
      warnings.push(
        `new bundle is active but generated rollback cleanup failed at ${rollbackRoot}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
};

const projectRootRaw = argumentValue('--project-root') ?? scriptRepoRoot;
if (!isAbsolute(projectRootRaw)) {
  fail('--project-root must be absolute', { projectRoot: projectRootRaw });
}
if (!existsSync(projectRootRaw)) {
  fail('project root does not exist', { projectRoot: projectRootRaw });
}
const projectRoot = realpathSync(projectRootRaw);
const outDir = resolve(
  argumentValue('--out') ?? join(scriptRepoRoot, 'apps/desktop/dist'),
);
const installDirRaw = argumentValue('--install');
const installDir = installDirRaw === undefined ? null : resolve(installDirRaw);
// The template is a build input OF THE TARGET ROOT: identity verification
// renders it from the project root, so reading it from anywhere else splits
// one contract into two files and fails the staged verify on first drift.
const templatePath = resolve(
  argumentValue('--template') ??
    join(projectRoot, 'apps/desktop/launcher-template.zsh'),
);
const migrationRecoveryPointRaw = argumentValue('--migration-recovery-point');
const migrationRecoveryPoint =
  migrationRecoveryPointRaw === undefined
    ? null
    : migrationRecoveryPointRaw;

const templateState = lstatSync(templatePath, { throwIfNoEntry: false });
if (templateState === undefined) {
  fail('launcher template is missing', { templatePath });
}
if (templateState.isSymbolicLink() || !templateState.isFile()) {
  fail('launcher template must be a regular non-symbolic-link file', {
    templatePath,
  });
}
const template = readFileSync(templatePath, 'utf8');
const placeholderCount = template.split(PLACEHOLDER).length - 1;
if (placeholderCount !== 1) {
  fail('launcher template must contain the project-root placeholder exactly once', {
    templatePath,
    placeholderCount,
  });
}
if (template.includes('MINDS_BUILDER_API_KEY')) {
  fail('launcher template must never reference the Minds Builder API key');
}

const identity = requireIdentity(projectRoot);
const rootBinding = computeAuthoritativeRootBinding(projectRoot);

const warnings: string[] = [];
requireFreshApiBuild(projectRoot);

requireCanonicalDirectory(outDir, 'output', true);
if (installDir !== null) {
  requireCanonicalDirectory(installDir, 'install', false);
}

const bundlePath = join(outDir, BUNDLE_NAME);
const installTarget =
  installDir === null ? null : join(installDir, BUNDLE_NAME);
if (installTarget === bundlePath) {
  fail('--install must not resolve to the same bundle as --out', {
    bundlePath,
  });
}
const migratedQuarantinedBundles: string[] = [];
const staleBuildEvidenceBundles: string[] = [];
const replacedPrevious = requireReplaceableDestination(
  bundlePath,
  projectRoot,
  'build_evidence',
  migrationRecoveryPoint,
  migratedQuarantinedBundles,
  staleBuildEvidenceBundles,
);
let replacedInstalled = false;
if (installTarget !== null) {
  replacedInstalled = requireReplaceableDestination(
    installTarget,
    projectRoot,
    'installed_launcher',
    migrationRecoveryPoint,
    migratedQuarantinedBundles,
    staleBuildEvidenceBundles,
  );
}

const stagingRoot = mkdtempSync(join(outDir, '.continuum-desktop-build-'));
const preparedBundle = join(stagingRoot, BUNDLE_NAME);
const executablePath = join(preparedBundle, 'Contents/MacOS/Continuum');
// split/join, not String.replace: a project root containing `$&`-style
// sequences must be stamped literally, never as a replacement pattern. The
// value itself is one single-quoted shell word so `$`, backticks, whitespace,
// quotes and newlines can never become launcher syntax.
try {
  mkdirSync(join(preparedBundle, 'Contents/MacOS'), { recursive: true });
  writeFileSync(join(preparedBundle, 'Contents/Info.plist'), INFO_PLIST);
  writeFileSync(join(preparedBundle, 'Contents/PkgInfo'), 'APPL????');
  writeFileSync(
    executablePath,
    renderDesktopLauncher(template, projectRoot, rootBinding.sha256),
  );
  chmodSync(executablePath, 0o755);
} catch (error) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('could not assemble the staged desktop bundle', {
    error: error instanceof Error ? error.message : String(error),
  });
}

const zshCheck = spawnSync('/bin/zsh', ['-n', executablePath], {
  encoding: 'utf8',
});
if (zshCheck.error !== undefined) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('zsh syntax check could not run', { error: zshCheck.error.message });
}
if (zshCheck.status !== 0) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('generated launcher failed zsh syntax check', {
    stderr: zshCheck.stderr,
  });
}
const plistCheck = spawnSync(
  '/usr/bin/plutil',
  ['-lint', join(preparedBundle, 'Contents/Info.plist')],
  { encoding: 'utf8' },
);
if (plistCheck.error !== undefined) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('plutil lint could not run', { error: plistCheck.error.message });
}
if (plistCheck.status !== 0) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('generated Info.plist failed plutil lint', {
    stdout: plistCheck.stdout,
    stderr: plistCheck.stderr,
  });
}

let buildIdentity: ContinuumBuildIdentityV1;
try {
  buildIdentity = createBuildIdentityRecord({
    authoritativeRoot: projectRoot,
    bundlePath: preparedBundle,
    bundleRole: 'build_evidence',
    registeredBuildEvidenceBundlePath: preparedBundle,
  });
  mkdirSync(join(preparedBundle, 'Contents/Resources'));
  writeFileSync(
    join(preparedBundle, 'Contents/Resources/ContinuumBuildIdentity.json'),
    renderBuildIdentityRecord(buildIdentity),
    { encoding: 'utf8', mode: 0o644 },
  );
  verifyBundleIdentity({
    authoritativeRoot: projectRoot,
    bundlePath: preparedBundle,
    bundleRole: 'build_evidence',
    registeredBuildEvidenceBundlePath: preparedBundle,
  });
} catch (error) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('staged desktop identity verification failed', {
    error: error instanceof Error ? error.message : String(error),
  });
}

try {
  publishPreparedBundle(
    preparedBundle,
    bundlePath,
    replacedPrevious,
    warnings,
  );
} catch (error) {
  rmSync(stagingRoot, { recursive: true, force: true });
  fail('could not publish the validated desktop bundle', {
    destination: bundlePath,
    error: error instanceof Error ? error.message : String(error),
  });
}
rmSync(stagingRoot, { recursive: true, force: true });

try {
  verifyBundleIdentity({
    authoritativeRoot: projectRoot,
    bundlePath,
    bundleRole: 'build_evidence',
    registeredBuildEvidenceBundlePath: bundlePath,
  });
} catch (error) {
  fail('published build-evidence identity verification failed', {
    destination: bundlePath,
    error: error instanceof Error ? error.message : String(error),
  });
}

let installedPath: string | null = null;
if (installDir !== null && installTarget !== null) {
  const installStagingRoot = mkdtempSync(
    join(installDir, '.continuum-desktop-install-'),
  );
  const preparedInstall = join(installStagingRoot, BUNDLE_NAME);
  try {
    cpSync(bundlePath, preparedInstall, { recursive: true });
    chmodSync(join(preparedInstall, 'Contents/MacOS/Continuum'), 0o755);
    writeFileSync(
      join(
        preparedInstall,
        'Contents/Resources/ContinuumBuildIdentity.json',
      ),
      renderBuildIdentityRecord({
        ...buildIdentity,
        bundleRole: 'installed_launcher',
      }),
      { encoding: 'utf8', mode: 0o644 },
    );
    verifyBundleIdentity({
      authoritativeRoot: projectRoot,
      bundlePath: preparedInstall,
      bundleRole: 'installed_launcher',
      registeredInstalledBundlePath: preparedInstall,
    });
  } catch (error) {
    rmSync(installStagingRoot, { recursive: true, force: true });
    fail('could not stage the desktop bundle for installation', {
      destination: installTarget,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  try {
    publishPreparedBundle(
      preparedInstall,
      installTarget,
      replacedInstalled,
      warnings,
    );
  } catch (error) {
    rmSync(installStagingRoot, { recursive: true, force: true });
    fail('could not publish the staged desktop installation', {
      destination: installTarget,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  rmSync(installStagingRoot, { recursive: true, force: true });
  installedPath = installTarget;
  try {
    verifyBundleIdentity({
      authoritativeRoot: projectRoot,
      bundlePath: installTarget,
      bundleRole: 'installed_launcher',
      registeredInstalledBundlePath: installTarget,
    });
  } catch (error) {
    fail('published installed-launcher identity verification failed', {
      destination: installTarget,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

console.log(
  JSON.stringify(
    {
      outcome: 'built',
      bundlePath,
      installedPath,
      replacedPrevious,
      replacedInstalled,
      projectRoot,
      launcher: {
        workspaceId: identity.workspaceId,
        apiPort: identity.apiPort,
        readsSecrets: false,
        pointsAtCanonicalRepository: true,
        rootBindingSha256: rootBinding.sha256,
        buildIdentityProtocol: buildIdentity.protocol,
      },
      identityRecord: {
        path: identity.identityPath,
        identitySource: identity.identitySource,
      },
      warnings,
      migratedQuarantinedBundles,
      staleBuildEvidenceReplaced: staleBuildEvidenceBundles.includes(bundlePath),
    },
    null,
    2,
  ),
);
