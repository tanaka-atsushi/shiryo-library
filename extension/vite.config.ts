import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const PORT = '4317';
// 通しのテストは、普段のアプリに触れないよう、別の番号と出力先を使う
const port = process.env.EXTENSION_PORT ?? PORT;
const manifest = readFileSync(path.join(import.meta.dirname, 'manifest.json'), 'utf8').replace(`127.0.0.1:${PORT}`, `127.0.0.1:${port}`);

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react(), {
    name: 'manifest',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'manifest.json', source: manifest }); },
  }],
  define: { __APP_ORIGIN__: JSON.stringify(`http://127.0.0.1:${port}`) },
  build: {
    outDir: process.env.EXTENSION_OUT ?? '../dist-extension', emptyOutDir: true, modulePreload: false,
    rollupOptions: {
      input: { panel: path.join(import.meta.dirname, 'panel.html'), background: path.join(import.meta.dirname, 'src/background.ts') },
      output: { entryFileNames: '[name].js' },
    },
  },
});
