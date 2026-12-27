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
test('学びノートを保存し、古い版からの保存は409で断る', async () => {
  const id = await addVideo(1);
  const file = `${crypto.randomUUID()}.png`;
  const blocks = [{ id: 'a', kind: 'text', text: '学び' }, { id: 'b', kind: 'image', file, ratio: 0.5, timeSec: 388, caption: '図', ink: [] }];
  expect((await call('GET', `/videos/${id}/note`)).body.rev).toBe(0);
  expect((await call('PUT', `/videos/${id}/note`, { baseRev: 0, blocks })).body).toMatchObject({ rev: 1, blocks });
  const r = await call('PUT', `/videos/${id}/note`, { baseRev: 0, blocks: [] });
  expect([r.status, r.body.error.code]).toEqual([409, 'conflict']);
  expect((await call('GET', `/videos/${id}/note`)).body.blocks).toEqual(blocks);
  expect((await call('PUT', '/videos/99/note', { baseRev: 0, blocks })).status).toBe(404);
});
test('1MBを超えるノートも保存できる', async () => {
  const id = await addVideo(1);
  const blocks = Array.from({ length: 15 }, (_, i) => ({ id: String(i), kind: 'text', text: 'x'.repeat(100_000) }));
  expect((await call('PUT', `/videos/${id}/note`, { baseRev: 0, blocks })).status).toBe(200);
});
test('形の正しくないノートは断る', async () => {
  const id = await addVideo(1);
  const image = { id: 'b', kind: 'image', file: `${crypto.randomUUID()}.png`, ratio: 0.5, timeSec: null, caption: '', ink: [] };
  for (const blocks of [
    'x', [null], [{ id: 'a', kind: 'video' }], [{ id: 'a', kind: 'text' }], [{ id: '', kind: 'text', text: '' }],
    [{ id: 'a', kind: 'text', text: '' }, { id: 'a', kind: 'text', text: '' }],
    [{ ...image, file: '../../.env' }], [{ ...image, ratio: 0 }], [{ ...image, timeSec: -1 }], [{ ...image, caption: 1 }], [{ ...image, ink: 'x' }],
  ]) expect([blocks, (await call('PUT', `/videos/${id}/note`, { baseRev: 0, blocks })).status]).toEqual([blocks, 400]);
  expect((await call('PUT', `/videos/${id}/note`, { blocks: [] })).status).toBe(400);
});
test('書き込みの線を保存し、正しくない線は断る', async () => {
  const id = await addVideo(1);
  const pen = { tool: 'pen', color: '#e0263c', width: 6, points: [[0, 0], [1000, 500]] };
  const put = (ink: unknown, baseRev = 0) => call('PUT', `/videos/${id}/note`,
    { baseRev, blocks: [{ id: 'b', kind: 'image', file: `${crypto.randomUUID()}.png`, ratio: 0.5, timeSec: null, caption: '', ink }] });
  for (const bad of [
    'x', [null], [{ ...pen, tool: 'spray' }], [{ ...pen, color: 'red' }], [{ ...pen, color: '"/><script>' }], [{ ...pen, width: 7 }], [{ ...pen, width: 18 }],
    [{ ...pen, points: [] }], [{ ...pen, points: [[0]] }], [{ ...pen, points: [[0, 0, 0]] }], [{ ...pen, points: [['0', 0]] }],
    [{ ...pen, points: [[-1, 0]] }], [{ ...pen, points: [[1001, 0]] }], [{ ...pen, points: [[0, 502]] }],
  ]) expect([bad, (await put(bad)).status]).toEqual([bad, 400]);
  const ink = [pen, { tool: 'marker', color: '#ffd800', width: 30, points: [[10.5, 20.5]] }];
  expect((await put(ink)).body.blocks[0].ink).toEqual(ink);
});
