import { execFileSync } from 'node:child_process';

/** 模擬のYouTube Data APIを使うアドオンを、使い捨ての場所に1回だけ作る。同時に作ると、Viteどうしがぶつかるため */
export default function buildExtension() {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'extension/vite.config.ts', '--logLevel', 'error'], {
    env: { ...process.env, EXTENSION_YOUTUBE_API: 'http://127.0.0.1:4397', EXTENSION_OUT: process.env.E2E_EXTENSION },
  });
}
