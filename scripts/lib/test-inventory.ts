import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const NODE_TEST_PATTERN = /\.(?:test|spec)\.[cm]?ts$/u;

/**
 * Resolve concrete root tests before invoking Node; an empty glob is a failure.
 *
 * The walk recurses. The flat version only detected TOTAL loss: a test moved
 * into a subdirectory of `tests/` was silently not discovered and simply never
 * ran, in both `pnpm check` and a direct `node --test` — the failure this
 * module exists to prevent, one directory level down.
 */
export const discoverNodeTestFiles = (directory: string): readonly string[] => {
  const found: string[] = [];
  const walk = (current: string): void => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      // An unreadable directory must not read as "no tests here": that is the
      // silent-loss mode again. Surface it instead of returning empty.
      throw new Error(`root test directory could not be read: ${current}`);
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile() && NODE_TEST_PATTERN.test(entry.name)) {
        found.push(path);
      } else if (
        entry.isSymbolicLink() &&
        NODE_TEST_PATTERN.test(entry.name)
      ) {
        throw new Error(`root test entry must not be a symbolic link: ${path}`);
      }
    }
  };
  walk(directory);
  return Object.freeze(found.sort());
};

export const requireNodeTestFiles = (directory: string): readonly string[] => {
  const files = discoverNodeTestFiles(directory);
  if (files.length === 0) {
    throw new Error(`root test inventory is empty: ${directory}`);
  }
  return files;
};
