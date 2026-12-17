import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/** MIT asks for its notice in every copy, and these two leave none in their code. `!` makes it survive minifying. */
const notices = ['croner', 'preact'].map(
  (name) => `${name}\n\n${readFileSync(path.resolve(currentDir, 'node_modules', name, 'LICENSE'), 'utf8').trim()}`,
);

export default defineConfig({
  plugins: [preact()],
  resolve: {
    alias: {
      '@n8n-fm/mascot': path.resolve(currentDir, '../mascot/src/launcher.ts'),
      '@n8n-fm/shared': path.resolve(currentDir, '../shared/src/index.ts'),
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(currentDir, 'src/index.ts'),
      name: 'N8nManagerFolder',
      formats: ['iife'],
      fileName: () => 'plugin.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        banner: `/*!\n${notices.join('\n\n')}\n*/`,
      },
    },
  },
});
