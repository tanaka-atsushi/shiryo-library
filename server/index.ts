import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { cleanOrphans } from './images.ts';
import { createYouTubeClient } from './youtube/client.ts';
import { everyDay, purgeExpired, refreshDue } from './youtube/refresh.ts';

process.chdir(path.resolve(import.meta.dirname, '..'));
const port = Number(process.env.PORT ?? 4317);
const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
mkdirSync(dataDir, { recursive: true });
const db = openDb(path.join(dataDir, 'library.db'));
const now = () => new Date();
purgeExpired(db, now()); // 期限切れの情報は、画面に出る前に消す
try { cleanOrphans(db, dataDir, now()); } catch (e) { console.error('使っていない画像を片付けられませんでした', e); }

const apiKey = process.env.YOUTUBE_API_KEY?.trim();
const yt = apiKey ? createYouTubeClient({ apiKey, baseUrl: process.env.YOUTUBE_API_BASE }) : null;
const app = createApp({ db, yt, dataDir, now, dev: process.argv.includes('--dev'), port });
app.use('*', serveStatic({ root: './dist' }));

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`http://127.0.0.1:${port} で起動しました。終了するには Ctrl+C を押してください。`);
  everyDay(() => refreshDue({ db, yt, now }));
});
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE'
    ? `アプリはすでに起動しているか、${port}番が使われています`
    : `起動できませんでした: ${e.message}`);
  process.exit(1);
});
