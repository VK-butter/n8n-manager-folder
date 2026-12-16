import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    lib: {
      entry: path.resolve(currentDir, 'src/index.ts'),
      name: 'N8nMascot',
      formats: ['iife'],
      fileName: () => 'mascot.js',
    },
  },
});
