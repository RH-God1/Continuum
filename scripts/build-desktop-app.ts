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
 *
 * `--install` copies the built bundle to `<dir>/Continuum.app`. An existing
 * bundle at either destination is replaced only when its Info.plist carries
 * this builder's CFBundleIdentifier — anything else is refused, never deleted.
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
import { fileURLToPath } from 'node:url';

const BUNDLE_IDENTIFIER = 'app.continuum.desktop-launcher';
const BUNDLE_NAME = 'Continuum.app';
const PLACEHOLDER = '__CONTINUUM_PROJECT_ROOT__';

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

/** One shell word, safe even when the canonical path contains quotes or `$`. */
const shellSingleQuote = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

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
}

const requireIdentity = (projectRoot: string): IdentitySummary => {
  const identityPath = join(projectRoot, 'data/live/live-identity.json');
  if (!existsSync(identityPath)) {
    return fail('live identity record is missing', { identityPath });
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

const replaceableBundle = (bundlePath: string): boolean => {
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

const requireReplaceableDestination = (bundlePath: string): boolean => {
  const state = lstatSync(bundlePath, { throwIfNoEntry: false });
  if (state === undefined) return false;
  if (state.isSymbolicLink()) {
    return fail('destination bundle is a symbolic link; refusing to follow it', {
      destination: bundlePath,
    });
  }
  if (!replaceableBundle(bundlePath)) {
    return fail(
      'destination already contains something that is not a Continuum launcher bundle; refusing to replace it',
      { destination: bundlePath },
    );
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
const templatePath = resolve(
  argumentValue('--template') ??
    join(scriptRepoRoot, 'apps/desktop/launcher-template.zsh'),
);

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
const replacedPrevious = requireReplaceableDestination(bundlePath);
let replacedInstalled = false;
if (installTarget !== null) {
  replacedInstalled = requireReplaceableDestination(installTarget);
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
    template.split(PLACEHOLDER).join(shellSingleQuote(projectRoot)),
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

let installedPath: string | null = null;
if (installDir !== null && installTarget !== null) {
  const installStagingRoot = mkdtempSync(
    join(installDir, '.continuum-desktop-install-'),
  );
  const preparedInstall = join(installStagingRoot, BUNDLE_NAME);
  try {
    cpSync(bundlePath, preparedInstall, { recursive: true });
    chmodSync(join(preparedInstall, 'Contents/MacOS/Continuum'), 0o755);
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
      },
      warnings,
    },
    null,
    2,
  ),
);
