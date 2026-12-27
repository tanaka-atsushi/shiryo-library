// 学びノートの試作を、開くだけで動く1つのHTMLにまとめる
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const here = import.meta.dirname;
const result = await build({
  configFile: false, root: here, logLevel: 'warn', plugins: [react()], define: { 'process.env.NODE_ENV': '"production"' },
  build: { write: false, target: 'chrome140', lib: { entry: path.join(here, 'main.tsx'), formats: ['es'], fileName: 'trial' } },
});
const files = (Array.isArray(result) ? result : [result]).flatMap(r => 'output' in r ? r.output : []);
const js = files.flatMap(f => f.type === 'chunk' ? [f.code] : []).join('\n').replaceAll('</script', '<\\/script');
const css = files.flatMap(f => f.type === 'asset' && f.fileName.endsWith('.css') ? [String(f.source)] : []).join('\n');
writeFileSync(path.join(here, 'note-editor.html'), `<!doctype html><html lang="ja"><meta charset="utf-8"><title>学びノートの試作</title>
<style>${css}</style><div id="root"></div><script type="module">${js}</script></html>`);
