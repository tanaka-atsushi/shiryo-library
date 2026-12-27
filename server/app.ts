import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { EXTENSION_ID } from '../shared/extension.ts';
import { transaction } from './db.ts';
import { UserError } from './errors.ts';
import { importUrl } from './importUrl.ts';
import { MAX_IMAGE, readImage, saveImage } from './images.ts';
import * as read from './input.ts';
import * as memos from './repo/memos.ts';
import * as notes from './repo/notes.ts';
import * as themes from './repo/themes.ts';
import * as videos from './repo/videos.ts';
import { YouTubeError, type YouTubeClient } from './youtube/client.ts';
import { refreshVideos } from './youtube/refresh.ts';

export type AppDeps = {
  db?: DatabaseSync; yt?: YouTubeClient | null; dataDir?: string; now?: () => Date; dev?: boolean; port?: number;
};

const YOUTUBE_FAILED = {
  quota: '本日の取得上限に達しました。明日もう一度試してください',
  key: 'APIキーが未設定か、正しくありません',
  network: 'YouTubeに接続できませんでした。ネット接続を確かめてください',
  temporary: 'YouTubeが一時的に応答できません。少し待ってから試してください',
  notFound: 'YouTubeで見つかりませんでした',
};

export function createApp(deps: AppDeps): Hono {
  const port = deps.port ?? 4317;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (deps.dev) for (const h of ['localhost:5173', '127.0.0.1:5173']) hosts.add(h);
  const origins = new Set([...[...hosts].map(h => `http://${h}`), `chrome-extension://${EXTENSION_ID}`]);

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
    // localhostのページに埋め込むと、プレイヤーの操作部分が出ないChromeがあった。127.0.0.1なら出る
    const url = new URL(c.req.url);
    if (c.req.method === 'GET' && c.req.header('host') === `localhost:${port}` && !url.pathname.startsWith('/api/')) {
      return c.redirect(`http://127.0.0.1:${port}${url.pathname}${url.search}`, 302);
    }
    await next();
  });
  app.onError((e, c) => {
    if (e instanceof UserError) return c.json({ error: { code: e.code, message: e.message } }, e.status);
    if (e instanceof YouTubeError) return c.json({ error: { code: e.reason, message: YOUTUBE_FAILED[e.reason] } }, 502);
    console.error(e);
    return c.json({ error: { code: 'internal', message: '処理できませんでした。もう一度試してください' } }, 500);
  });
  app.get('/api/health', c => c.json({ ok: true }));
  if (deps.db) addRoutes(app, { db: deps.db, yt: deps.yt ?? null, now: deps.now ?? (() => new Date()), dataDir: deps.dataDir });
  app.all('/api/*', c => c.json({ error: { code: 'notFound', message: '見つかりません' } }, 404));
  return app;
}

function addRoutes(app: Hono, deps: { db: DatabaseSync; yt: YouTubeClient | null; now: () => Date; dataDir?: string }) {
  const { db, now } = deps;
  const video = (id: number) => {
    const found = videos.getVideo(db, id, now());
    if (!found) throw new UserError('動画が見つかりません', 'notFound', 404);
    return found;
  };
  const limit = (maxSize: number) => bodyLimit({
    maxSize, onError: c => c.json({ error: { code: 'tooLarge', message: '内容が大きすぎます' } }, 413),
  });
  // 画像と、書き込みの線が増えるノートだけは、大きい内容も受け取る
  const small = limit(1024 * 1024), large = limit(MAX_IMAGE);
  app.use('/api/*', (c, next) => (/^\/api\/(images|videos\/\d+\/note)$/.test(c.req.path) ? large : small)(c, next));

  app.get('/api/status', c => c.json({ hasKey: deps.yt !== null }));
  app.post('/api/import', async c => {
    const b = await read.readBody(c);
    const choose = b.choose === 'video' || b.choose === 'playlist' ? b.choose : undefined;
    const result = await importUrl(deps, {
      url: read.text(b.url, 'URL', 2000), themeId: read.orNull(b.themeId ?? null, v => read.id(v, 'テーマ')), choose,
    });
    return 'needsChoice' in result ? c.json(result, 409) : c.json(result);
  });

  app.get('/api/videos', c => {
    const theme = c.req.query('theme');
    return c.json(videos.listVideos(db, now(), {
      themeId: theme === 'none' ? 'none' : read.opt(theme, v => read.id(v, 'テーマ')),
      status: read.opt(c.req.query('status'), read.status), tag: c.req.query('tag'),
    }));
  });
  app.post('/api/videos/bulk', async c => {
    const b = await read.readBody(c);
    const ids = read.ids(b.ids);
    const add = read.opt(b.addThemeId, v => read.id(v, 'テーマ'));
    const remove = read.opt(b.removeThemeId, v => read.id(v, 'テーマ'));
    const tags = read.opt(b.addTags, v => read.texts(v, 'タグ'));
    ids.forEach(video);
    transaction(db, () => {
      if (add) themes.addToTheme(db, add, ids);
      if (remove) themes.removeFromTheme(db, remove, ids);
      if (tags) videos.addTags(db, ids, tags);
    });
    return c.json({ ok: true });
  });
  app.put('/api/videos/order', async c => {
    videos.reorderVideos(db, read.ids((await read.readBody(c)).ids));
    return c.json({ ok: true });
  });
  app.patch('/api/videos/:id', async c => {
    const id = read.id(c.req.param('id'));
    const b = await read.readBody(c);
    const patch = {
      customName: read.opt(b.customName, v => read.orNull(v, x => read.text(x, '名前'))),
      status: read.opt(b.status, read.status), positionSec: read.opt(b.positionSec, read.seconds),
    };
    video(id);
    videos.updateVideo(db, id, patch);
    return c.json(video(id));
  });
  app.delete('/api/videos/:id', c => {
    videos.deleteVideo(db, read.id(c.req.param('id')));
    return c.json({ ok: true });
  });
  app.post('/api/videos/:id/refresh', async c => {
    const target = video(read.id(c.req.param('id')));
    await refreshVideos(deps, [target]);
    return c.json(video(target.id));
  });
  app.put('/api/videos/:id/tags', async c => {
    const id = read.id(c.req.param('id'));
    const tags = read.texts((await read.readBody(c)).tags, 'タグ');
    video(id);
    videos.setTags(db, id, tags);
    return c.json(video(id));
  });

  app.get('/api/videos/:id/memos', c => c.json(memos.listMemos(db, video(read.id(c.req.param('id'))).id)));
  app.post('/api/videos/:id/memos', async c => {
    const { id } = video(read.id(c.req.param('id')));
    const b = await read.readBody(c);
    return c.json(memos.createMemo(db, id, { timeSec: read.timeSec(b.timeSec ?? null), body: read.memoBody(b.body) }, now()));
  });
  app.patch('/api/memos/:id', async c => {
    const b = await read.readBody(c);
    const patch: Partial<memos.MemoInput> = {};
    if (b.timeSec !== undefined) patch.timeSec = read.timeSec(b.timeSec);
    if (b.body !== undefined) patch.body = read.memoBody(b.body);
    return c.json(memos.updateMemo(db, read.id(c.req.param('id')), patch, now()));
  });
  app.delete('/api/memos/:id', c => {
    memos.deleteMemo(db, read.id(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.get('/api/videos/:id/note', c => c.json(notes.getNote(db, video(read.id(c.req.param('id'))).id)));
  app.put('/api/videos/:id/note', async c => {
    const { id } = video(read.id(c.req.param('id')));
    const b = await read.readBody(c);
    return c.json(notes.saveNote(db, id, read.rev(b.baseRev), read.blocks(b.blocks), now()));
  });
  const { dataDir } = deps;
  if (dataDir) {
    app.post('/api/images', async c => c.json(saveImage(dataDir, new Uint8Array(await c.req.arrayBuffer()))));
    app.get('/api/images/:file', c => {
      const { bytes, type } = readImage(dataDir, c.req.param('file'));
      // 名前は使い回さないので、一度読んだら変わらない
      return c.body(bytes, 200, { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' });
    });
  }

  app.get('/api/themes', c => c.json(themes.listThemes(db)));
  app.post('/api/themes', async c => {
    const b = await read.readBody(c);
    return c.json(themes.createTheme(db, read.text(b.name, 'テーマの名前', 100), read.orNull(b.parentId ?? null, v => read.id(v, '親テーマ'))));
  });
  app.patch('/api/themes/:id', async c => {
    const b = await read.readBody(c);
    return c.json(themes.updateTheme(db, read.id(c.req.param('id')), {
      name: read.opt(b.name, v => read.text(v, 'テーマの名前', 100)),
      parentId: read.opt(b.parentId, v => read.orNull(v, x => read.id(x, '親テーマ'))),
    }));
  });
  app.delete('/api/themes/:id', c => {
    themes.deleteTheme(db, read.id(c.req.param('id')));
    return c.json({ ok: true });
  });
  app.put('/api/themes/:id/order', async c => {
    themes.reorderTheme(db, read.id(c.req.param('id')), read.ids((await read.readBody(c)).ids));
    return c.json({ ok: true });
  });
}
