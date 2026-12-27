import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';

process.chdir(path.resolve(import.meta.dirname, '..'));
const port = Number(process.env.PORT ?? 4317);
const app = createApp({ dev: process.argv.includes('--dev'), port });
app.use('*', serveStatic({ root: './dist' }));

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`http://localhost:${port} で起動しました。終了するには Ctrl+C を押してください。`);
});
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE'
    ? `アプリはすでに起動しているか、${port}番が使われています`
    : `起動できませんでした: ${e.message}`);
  process.exit(1);
});
