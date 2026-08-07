import { accessSync, constants, statSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';

/**
 * Resolve how a script that is already running under pnpm can invoke pnpm
 * again without betting on a global `pnpm` executable.
 *
 * Background (2026-08-07 desktop-landing audit): this repository is driven
 * through `corepack pnpm …`, and corepack does not place a `pnpm` shim on
 * the PATH of script children. `spawnSync('pnpm', …)` therefore failed with
 * ENOENT — and a spawn *error* carries no exit status, which the old gate
 * loop treated as a silent stop with no output at all. The gate must both
 * resolve pnpm robustly and fail loudly; the loud half lives in the callers.
 *
 * Resolution order:
 * 1. `npm_execpath` when it names a pnpm CLI entry — re-enter the exact
 *    pnpm that is running this script (via the current Node binary when the
 *    entry is JavaScript, directly when it is a native executable);
 * 2. a `corepack` executable on PATH (`corepack pnpm …`) — corepack ships
 *    with every Node this repository supports (engines >= 24);
 * 3. bare `pnpm` on PATH as the final fallback (the original behavior).
 */
export interface NestedPnpmInvocation {
  /** argv[0] to spawn. */
  readonly command: string;
  /** Arguments that must precede the pnpm arguments proper. */
  readonly leadingArgs: readonly string[];
  readonly source: 'npm_execpath' | 'corepack' | 'path_pnpm';
}

const isReadableFile = (candidate: string): boolean => {
  try {
    return statSync(candidate).isFile();
  } catch {
    return false;
  }
};

const isExecutableFile = (candidate: string): boolean => {
  try {
    accessSync(candidate, constants.X_OK);
    return statSync(candidate).isFile();
  } catch {
    return false;
  }
};

export const findExecutableOnPath = (
  environment: Readonly<Record<string, string | undefined>>,
  executable: string,
): string | null => {
  const raw = environment['PATH'] ?? '';
  for (const directory of raw.split(delimiter)) {
    if (directory.length === 0) continue;
    const candidate = join(directory, executable);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
};

const namesPnpmCli = (execPath: string): boolean =>
  /^pnpm(?:\.[cm]?js)?$/u.test(basename(execPath).toLowerCase());

export const resolveNestedPnpm = (
  environment: Readonly<Record<string, string | undefined>>,
  nodeExecPath: string,
): NestedPnpmInvocation => {
  const execPath = environment['npm_execpath'];
  if (execPath !== undefined && namesPnpmCli(execPath) && isReadableFile(execPath)) {
    if (/\.[cm]?js$/u.test(execPath.toLowerCase())) {
      return Object.freeze({
        command: nodeExecPath,
        leadingArgs: Object.freeze([execPath]),
        source: 'npm_execpath' as const,
      });
    }
    return Object.freeze({
      command: execPath,
      leadingArgs: Object.freeze([] as string[]),
      source: 'npm_execpath' as const,
    });
  }
  const corepack = findExecutableOnPath(environment, 'corepack');
  if (corepack !== null) {
    return Object.freeze({
      command: corepack,
      leadingArgs: Object.freeze(['pnpm']),
      source: 'corepack' as const,
    });
  }
  return Object.freeze({
    command: 'pnpm',
    leadingArgs: Object.freeze([] as string[]),
    source: 'path_pnpm' as const,
  });
};
