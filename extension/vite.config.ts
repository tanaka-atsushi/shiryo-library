import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const GOOGLE = 'https://www.googleapis.com';
// 通しのテストは、本物のYouTubeにつながないよう、模擬のものと別の出力先を使う
const fake = process.env.EXTENSION_YOUTUBE_API;
const text = readFileSync(path.join(import.meta.dirname, 'manifest.json'), 'utf8');
const manifest = fake ? text.replace(`${GOOGLE}/*`, `${fake}/*`) : text;

// Googleのログインの窓も出さず、許可の印だけを模擬のものにする
const fakeLogin = `{
  const { identity, storage: { local } = {} } = globalThis.chrome ?? {};
  if (identity) Object.assign(identity, {
    async getAuthToken({ interactive }) {
      if (interactive) await local.set({ fakeLogin: true });
      if (!(await local.get('fakeLogin')).fakeLogin) throw new Error('OAuth2 not granted or revoked.');
      return { token: 'fake-token' };
    },
    removeCachedAuthToken: async () => {}, clearAllCachedAuthTokens: () => local.remove('fakeLogin'),
  });
}`;

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react(), {
    name: 'manifest',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'manifest.json', source: manifest }); },
  }],
  define: { __YOUTUBE_API__: JSON.stringify(fake ?? `${GOOGLE}/youtube/v3`) },
  build: {
    outDir: process.env.EXTENSION_OUT ?? '../dist-extension', emptyOutDir: true, modulePreload: false,
    rollupOptions: {
      input: {
        panel: path.join(import.meta.dirname, 'panel.html'), library: path.join(import.meta.dirname, 'library.html'),
        picture: path.join(import.meta.dirname, 'picture.html'),
        background: path.join(import.meta.dirname, 'src/background.ts'),
      },
      output: { entryFileNames: '[name].js', ...(fake && { banner: fakeLogin }) },
    },
  },
});
