import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';

export type AppDeps = { db?: DatabaseSync; dataDir?: string; now?: () => Date; dev?: boolean; port?: number };

export function createApp(deps: AppDeps): Hono {
  const port = deps.port ?? 4317;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (deps.dev) for (const h of ['localhost:5173', '127.0.0.1:5173']) hosts.add(h);
  const origins = new Set([...hosts].map(h => `http://${h}`));

  const app = new Hono();
  app.use(async (c, next) => {
    // 埋め込みプレイヤーはRefererがないとエラー153になるため、no-referrerにしない
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    const origin = c.req.header('origin');
    if (!hosts.has(c.req.header('host') ?? '') || (origin && !origins.has(origin))) {
      return c.json({ error: { code: 'forbidden', message: 'この場所からは使えません' } }, 403);
    }
    await next();
  });
  app.get('/api/health', c => c.json({ ok: true }));
  return app;
}
