import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@continuum/colophon-seal': fileURLToPath(
        new URL('../../packages/colophon-seal/src/index.ts', import.meta.url),
      ),
      '@continuum/memory-kernel': fileURLToPath(
        new URL('../../packages/memory-kernel/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
