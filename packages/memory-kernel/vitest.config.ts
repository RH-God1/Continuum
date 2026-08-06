import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@personal-brain/platform-crypto': fileURLToPath(
        new URL('./vendor/platform-crypto/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['vendor/**/test/**/*.test.ts', 'test/**/*.test.ts']
  }
});
