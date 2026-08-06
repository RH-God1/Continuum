import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@continuum/contracts': fileURLToPath(
        new URL('../contracts/src/index.ts', import.meta.url),
      ),
      '@continuum/diel-memory-kernel': fileURLToPath(
        new URL('../diel-memory-kernel/src/index.ts', import.meta.url),
      ),
      '@continuum/memory-domain': fileURLToPath(
        new URL('../continuum-memory-domain/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
