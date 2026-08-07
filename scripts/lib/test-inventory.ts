import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Resolve concrete root tests before invoking Node; an empty glob is a failure. */
export const discoverNodeTestFiles = (directory: string): readonly string[] => {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return Object.freeze([]);
  }
  return Object.freeze(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.test.ts'))
      .map((entry) => join(directory, entry.name))
      .sort(),
  );
};

export const requireNodeTestFiles = (directory: string): readonly string[] => {
  const files = discoverNodeTestFiles(directory);
  if (files.length === 0) {
    throw new Error(`root test inventory is empty: ${directory}`);
  }
  return files;
};
