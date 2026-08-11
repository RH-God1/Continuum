import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@continuum/agency': fileURLToPath(
        new URL('../agency/src/index.ts', import.meta.url),
      ),
      '@continuum/colophon': fileURLToPath(
        new URL('../colophon/src/index.ts', import.meta.url),
      ),
      '@continuum/colophon-seal': fileURLToPath(
        new URL('../colophon-seal/src/index.ts', import.meta.url),
      ),
      '@continuum/contracts': fileURLToPath(
        new URL('../contracts/src/index.ts', import.meta.url),
      ),
      '@continuum/memory-kernel': fileURLToPath(
        new URL('../memory-kernel/src/index.ts', import.meta.url),
      ),
      '@continuum/memory-domain': fileURLToPath(
        new URL('../continuum-memory-domain/src/index.ts', import.meta.url),
      ),
      '@continuum/minds-adapter': fileURLToPath(
        new URL('../minds-adapter/src/index.ts', import.meta.url),
      ),
      '@continuum/storage-sqlite': fileURLToPath(
        new URL('../storage-sqlite/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
