import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@continuum/contracts': fileURLToPath(
        new URL('../../packages/contracts/src/index.ts', import.meta.url),
      ),
      '@continuum/colophon-seal': fileURLToPath(
        new URL('../../packages/colophon-seal/src/index.ts', import.meta.url),
      ),
      '@continuum/agency': fileURLToPath(
        new URL('../../packages/agency/src/index.ts', import.meta.url),
      ),
      '@continuum/controller': fileURLToPath(
        new URL('../../packages/controller/src/index.ts', import.meta.url),
      ),
      '@continuum/memory-kernel': fileURLToPath(
        new URL(
          '../../packages/memory-kernel/src/index.ts',
          import.meta.url,
        ),
      ),
      '@continuum/memory-domain': fileURLToPath(
        new URL(
          '../../packages/continuum-memory-domain/src/index.ts',
          import.meta.url,
        ),
      ),
      '@continuum/minds-adapter': fileURLToPath(
        new URL('../../packages/minds-adapter/src/index.ts', import.meta.url),
      ),
      '@continuum/storage-sqlite': fileURLToPath(
        new URL('../../packages/storage-sqlite/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
