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
  mkdirSync,
  readFileSync,
  realpathSync,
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
  return process.argv[index + 1];
};

const fail = (problem: string, extra?: Record<string, unknown>): never => {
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

const replaceableBundle = (bundlePath: string): boolean => {
  const plistPath = join(bundlePath, 'Contents/Info.plist');
  if (!existsSync(plistPath)) return false;
  try {
    return readFileSync(plistPath, 'utf8').includes(BUNDLE_IDENTIFIER);
  } catch {
    return false;
  }
};

const removeIfOurs = (bundlePath: string): boolean => {
  if (!existsSync(bundlePath)) return false;
  if (!replaceableBundle(bundlePath)) {
    return fail(
      'destination already contains something that is not a Continuum launcher bundle; refusing to replace it',
      { destination: bundlePath },
    );
  }
  rmSync(bundlePath, { recursive: true });
  return true;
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

if (!existsSync(templatePath)) {
  fail('launcher template is missing', { templatePath });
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
const apiMain = join(projectRoot, 'apps/api/dist/src/main.js');
if (!existsSync(apiMain)) {
  warnings.push(
    'apps/api/dist/src/main.js is not built yet; the launcher will refuse to start until `corepack pnpm check` (or build) has run',
  );
}

const bundlePath = join(outDir, BUNDLE_NAME);
const replacedPrevious = removeIfOurs(bundlePath);
mkdirSync(join(bundlePath, 'Contents/MacOS'), { recursive: true });
writeFileSync(join(bundlePath, 'Contents/Info.plist'), INFO_PLIST);
writeFileSync(join(bundlePath, 'Contents/PkgInfo'), 'APPL????');
const executablePath = join(bundlePath, 'Contents/MacOS/Continuum');
// split/join, not String.replace: a project root containing `$&`-style
// sequences must be stamped literally, never as a replacement pattern.
writeFileSync(executablePath, template.split(PLACEHOLDER).join(projectRoot));
chmodSync(executablePath, 0o755);

const zshCheck = spawnSync('/bin/zsh', ['-n', executablePath], {
  encoding: 'utf8',
});
if (zshCheck.error !== undefined) {
  fail('zsh syntax check could not run', { error: zshCheck.error.message });
}
if (zshCheck.status !== 0) {
  fail('generated launcher failed zsh syntax check', {
    stderr: zshCheck.stderr,
  });
}
const plistCheck = spawnSync(
  '/usr/bin/plutil',
  ['-lint', join(bundlePath, 'Contents/Info.plist')],
  { encoding: 'utf8' },
);
if (plistCheck.error !== undefined) {
  fail('plutil lint could not run', { error: plistCheck.error.message });
}
if (plistCheck.status !== 0) {
  fail('generated Info.plist failed plutil lint', {
    stdout: plistCheck.stdout,
    stderr: plistCheck.stderr,
  });
}

let installedPath: string | null = null;
let replacedInstalled = false;
if (installDir !== null) {
  if (!existsSync(installDir)) {
    fail('install directory does not exist', { installDir });
  }
  const target = join(installDir, BUNDLE_NAME);
  replacedInstalled = removeIfOurs(target);
  cpSync(bundlePath, target, { recursive: true });
  chmodSync(join(target, 'Contents/MacOS/Continuum'), 0o755);
  installedPath = target;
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
