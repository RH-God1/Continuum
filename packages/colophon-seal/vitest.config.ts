import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@continuum/memory-kernel': fileURLToPath(
        new URL('../memory-kernel/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // This package intentionally runs exhaustive Merkle prefix checks,
    // reference-oracle comparisons, and 512 structure mutations. They are
    // correctness gates rather than latency benchmarks, so do not couple
    // their validity to Vitest's generic 5-second default under host load.
    testTimeout: 15_000,
  },
});
