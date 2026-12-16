import path from 'node:path';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../..');

export default defineConfig({
  root: currentDir,
  plugins: [preact()],
  resolve: {
    alias: {
      '@n8n-fm/shared': path.resolve(currentDir, '../../shared/src/index.ts'),
    },
  },
  server: {
    port: 5179,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
  },
});
