import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@burns-8d/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@burns-8d/trajectories': path.resolve(__dirname, 'packages/trajectories/src/index.ts'),
      '@burns-8d/binaural-engine': path.resolve(__dirname, 'packages/binaural-engine/src/index.ts'),
      '@burns-8d/stem-separator': path.resolve(__dirname, 'packages/stem-separator/src/index.ts'),
      '@burns-8d/soundstage-ui': path.resolve(__dirname, 'packages/soundstage-ui/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    environment: 'node',
    globals: false,
  },
});
