import type { DatabaseSync } from 'node:sqlite';
import { createApp, type AppDeps } from './app.ts';
import { openDb } from './db.ts';
import { NOW, fakeClient, vid } from './testing.ts';

let db: DatabaseSync;
beforeEach(() => { db = openDb(':memory:'); });
afterEach(() => db.close());
async function call(method: string, path: string, body?: unknown, deps: Partial<AppDeps> = {}) {
  const app = createApp({ db, yt: fakeClient(), now: () => NOW, ...deps });
  const res = await app.request(`http://localhost:4317/api${path}`, {
    method, headers: { host: 'localhost:4317', 'content-type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() as any };
}
const addVideo = async (n: number) =>
  (await call('POST', '/import', { url: `https://youtu.be/${vid(n)}`, themeId: null })).body.videoIds[0] as number;

test('登録、テーマ、タグ、並べ替え、削除が通しで動く', async () => {
  const [a, b] = [await addVideo(1), await addVideo(2)];
  const theme = (await call('POST', '/themes', { name: '研究', parentId: null })).body;
  expect((await call('POST', '/videos/bulk', { ids: [a, b], addThemeId: theme.id, addTags: ['重要'] })).status).toBe(200);
  await call('PUT', `/themes/${theme.id}/order`, { ids: [b, a] });
  expect((await call('PUT', '/videos/order', { ids: [a, b] })).status).toBe(200);
  expect((await call('GET', '/videos')).body.map((v: any) => v.id)).toEqual([a, b]);
  expect((await call('GET', `/videos?theme=${theme.id}&tag=${encodeURIComponent('重要')}`)).body.map((v: any) => v.id)).toEqual([b, a]);
  await call('POST', '/videos/bulk', { ids: [a], removeThemeId: theme.id });
  expect((await call('GET', '/videos?theme=none')).body.map((v: any) => v.id)).toEqual([a]);
  expect((await call('PATCH', `/videos/${a}`, { customName: '名前', status: 'watched', positionSec: 3.5 })).body).toMatchObject({ customName: '名前', status: 'watched', positionSec: 3.5 });
  expect((await call('PUT', `/videos/${a}/tags`, { tags: ['x'] })).body.tags).toEqual(['x']);
  expect((await call('PATCH', `/themes/${theme.id}`, { name: '調査' })).body.name).toBe('調査');
  expect((await call('DELETE', `/videos/${a}`)).status).toBe(200);
  expect((await call('DELETE', `/themes/${theme.id}`)).status).toBe(200);
  expect((await call('GET', '/themes')).body).toEqual([]);
  expect((await call('GET', '/videos')).body).toHaveLength(1);
});
test('両方を含むURLは409で選択を求める', async () => {
  const r = await call('POST', '/import', { url: `https://www.youtube.com/watch?v=${vid(1)}&list=PLabcdefghijklmnop`, themeId: null });
  expect(r).toEqual({ status: 409, body: { needsChoice: true } });
});
test('キーがなくても一覧は見られる', async () => {
  expect((await call('GET', '/videos', undefined, { yt: null })).status).toBe(200);
  expect((await call('GET', '/status', undefined, { yt: null })).body).toEqual({ hasKey: false });
  expect((await call('GET', '/status')).body).toEqual({ hasKey: true });
});
test('誤った入力は、画面に出せる文で断る', async () => {
  const id = await addVideo(1);
  for (const [method, path, body] of [
    ['PATCH', `/videos/${id}`, { status: 'x' }], ['PATCH', `/videos/${id}`, { positionSec: -1 }],
    ['PATCH', `/videos/${id}`, { customName: 5 }], ['PUT', `/videos/${id}/tags`, { tags: 'x' }],
    ['POST', '/videos/bulk', { ids: ['1'] }], ['POST', '/import', {}], ['POST', '/import', '{壊れた'],
    ['GET', '/videos?status=x', undefined], ['PATCH', '/videos/abc', {}],
  ] as const) {
    const r = await call(method, path, body);
    expect([path, r.status, typeof r.body.error?.message]).toEqual([path, 400, 'string']);
  }
  expect((await call('PATCH', '/videos/99', { status: 'watched' })).status).toBe(404);
  expect((await call('GET', '/nothing')).status).toBe(404);
});
test('想定外の失敗では内部の情報を出さない', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const r = await call('GET', '/videos', undefined, { now: () => { throw new Error('秘密の内部情報'); } });
  expect(r.status).toBe(500);
  expect(JSON.stringify(r.body)).not.toContain('秘密');
});
test('メモの追加、修正、削除が通しで動き、誤った入力を断る', async () => {
  const id = await addVideo(1);
  const memo = (await call('POST', `/videos/${id}/memos`, { timeSec: 192.7, body: ' 定義\n2行目 ' })).body;
  expect(memo).toMatchObject({ videoId: id, timeSec: 192, body: '定義\n2行目' });
  expect((await call('PATCH', `/memos/${memo.id}`, { timeSec: null })).body.timeSec).toBeNull();
  expect((await call('GET', `/videos/${id}/memos`)).body).toHaveLength(1);
  for (const body of [{ timeSec: -1, body: 'x' }, { timeSec: 1, body: '  ' }, { timeSec: 1 }, { timeSec: '1', body: 'x' }]) {
    expect((await call('POST', `/videos/${id}/memos`, body)).status).toBe(400);
  }
  expect((await call('PATCH', `/memos/${memo.id}`, { body: '' })).status).toBe(400);
  expect((await call('POST', '/videos/99/memos', { timeSec: 1, body: 'x' })).status).toBe(404);
  expect((await call('GET', '/videos/99/memos')).status).toBe(404);
  expect((await call('DELETE', `/memos/${memo.id}`)).status).toBe(200);
  expect((await call('GET', `/videos/${id}/memos`)).body).toEqual([]);
});
