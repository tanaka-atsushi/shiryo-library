import 'fake-indexeddb/auto';
import type { ImportResult, NoteBlock } from '../../shared/types.ts';
import { ApiError } from './errors.ts';
import { createLocalApi } from './localApi.ts';
import type { LibraryDb } from './store/db.ts';
import { NOW, fakeClient, freshDb, images, vid } from './testing.ts';
import type { YouTubeClient } from './youtube/client.ts';

let db: LibraryDb, yt: YouTubeClient | null, now: () => Date;
let api: ReturnType<typeof createLocalApi>;
beforeEach(async () => {
  db = await freshDb(); yt = fakeClient(); now = () => NOW;
  api = createLocalApi({ db, yt: async () => yt, now: () => now() });
});
afterEach(() => { db.close(); vi.restoreAllMocks(); });
const addVideo = async (n: number) => (await api.importUrl(`https://youtu.be/${vid(n)}`, null) as ImportResult).videoIds[0]!;
const ids = async (theme?: number) => (await api.videos(theme)).map(v => v.id);
const bad = (p: Promise<unknown>, code = 'invalid') => expect(p).rejects.toMatchObject({ constructor: ApiError, code });

test('登録、テーマ、タグ、並べ替え、削除が通しで動く', async () => {
  const [a, b] = [await addVideo(1), await addVideo(2)];
  const theme = await api.createTheme('研究', null);
  await api.bulk([a, b], { addThemeId: theme.id, addTags: ['重要'] });
  await api.orderTheme(theme.id, [b, a]);
  expect(await api.order(theme.id)).toEqual([b, a]);
  await api.orderVideos([a, b]);
  expect([await ids(), await ids(theme.id)]).toEqual([[a, b], [b, a]]);
  await api.bulk([a], { removeThemeId: theme.id });
  expect(await ids(theme.id)).toEqual([b]);
  expect(await api.order(theme.id)).toEqual([b]);
  expect(await api.patchVideo(a, { customName: '名前', status: 'watched', positionSec: 3.5 })).toMatchObject({ customName: '名前', status: 'watched', positionSec: 3.5, tags: ['重要'] });
  expect((await api.setTags(a, ['x'])).tags).toEqual(['x']);
  expect((await api.renameTheme(theme.id, '調査')).name).toBe('調査');
  await api.deleteVideo(a);
  await api.deleteTheme(theme.id);
  expect([await api.themes(), await ids()]).toEqual([[], [b]]);
});
test('両方を含むURLは選択を求める', async () =>
  expect(await api.importUrl(`https://www.youtube.com/watch?v=${vid(1)}&list=PLabcdefghijklmnop`, null)).toEqual({ needsChoice: true }));
test('キーがなくても一覧は見られ、後から設定すると使える', async () => {
  yt = null;
  expect([await api.status(), await api.videos()]).toEqual([{ hasKey: false }, []]);
  yt = fakeClient();
  expect(await api.status()).toEqual({ hasKey: true });
  await addVideo(1);
});
test('誤った入力は断り、何も変えない', async () => {
  const id = await addVideo(1), before = await api.videos();
  await bad(api.patchVideo(id, { status: 'x' as never }));
  await bad(api.patchVideo(id, { positionSec: -1 }));
  await bad(api.patchVideo(id, { positionSec: NaN }));
  await bad(api.patchVideo(id, { customName: 'x'.repeat(501) }));
  await bad(api.setTags(id, ['x'.repeat(101)]));
  await bad(api.createTheme('x'.repeat(101), null));
  await bad(api.importUrl('x'.repeat(2001), null));
  await bad(api.patchVideo(99, { status: 'watched' }), 'notFound');
  await bad(api.setTags(99, ['x']), 'notFound');
  expect(await api.videos()).toEqual(before);
});
test('まとめて変える途中で動画が見つからなければ、どれも変えない', async () => {
  const id = await addVideo(1);
  await bad(api.bulk([id, 99], { addTags: ['重要'] }), 'notFound');
  expect((await api.videos())[0]!.tags).toEqual([]);
});
test('YouTubeの失敗は、画面に出せる文にする', async () => {
  const id = await addVideo(1);
  yt = fakeClient({ failVideos: 'network' });
  await expect(api.refreshVideo(id)).rejects.toMatchObject({ code: 'network', message: 'YouTubeに接続できませんでした。ネット接続を確かめてください' });
  expect((await api.videos())[0]!.meta).not.toBeNull();
  yt = null;
  await bad(api.refreshVideo(id), 'key');
  yt = fakeClient({ missing: [vid(1)] });
  expect(await api.refreshVideo(id)).toMatchObject({ unavailable: true, meta: null });
});
test('想定外の失敗では内部の情報を出さず、場所の不足と古い画面は、することを伝える', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const failWith = async (e: Error) => { now = () => { throw e; }; return api.videos().catch((x: Error) => x.message); };
  expect(await failWith(new Error('秘密の内部情報'))).toBe('処理できませんでした。もう一度試してください');
  expect(await failWith(new DOMException('x', 'QuotaExceededError'))).toContain('空き');
  now = () => NOW;
  db.close();
  await expect(api.videos()).rejects.toMatchObject({ code: 'outdated', message: expect.stringContaining('読み直して') });
});
test('メモの追加、修正、削除が通しで動き、誤った入力を断る', async () => {
  const id = await addVideo(1);
  const memo = await api.addMemo(id, { timeSec: 192.7, body: ' 定義\n2行目 ' });
  expect(memo).toMatchObject({ videoId: id, timeSec: 192, body: '定義\n2行目' });
  expect((await api.patchMemo(memo.id, { timeSec: null })).timeSec).toBeNull();
  await bad(api.addMemo(id, { timeSec: -1, body: 'x' }));
  await bad(api.addMemo(id, { timeSec: 1, body: '  ' }));
  await bad(api.patchMemo(memo.id, { body: '' }));
  await bad(api.addMemo(99, { timeSec: 1, body: 'x' }), 'notFound');
  await bad(api.memos(99), 'notFound');
  await api.deleteMemo(memo.id);
  expect(await api.memos(id)).toEqual([]);
});
test('学びノートと画像を保存し、古い版からの保存は断る', async () => {
  const id = await addVideo(1);
  const { file } = await api.uploadImage(new Blob([images.png()]));
  const pen = { tool: 'pen' as const, color: '#e0263c', width: 6, points: [[0, 0], [1000, 500]] as [number, number][] };
  const blocks: NoteBlock[] = [{ id: 'a', kind: 'text', text: '学び' }, { id: 'b', kind: 'image', file, ratio: 0.5, timeSec: 388, caption: '図', ink: [pen] }];
  expect((await api.note(id)).rev).toBe(0);
  expect(await api.saveNote(id, 0, blocks)).toMatchObject({ rev: 1, blocks });
  await bad(api.saveNote(id, 0, []), 'conflict');
  expect((await api.note(id)).blocks).toEqual(blocks);
  expect((await api.image(file) as Blob).size).toBe(64);
  await bad(api.saveNote(99, 0, blocks), 'notFound');
  await bad(api.note(99), 'notFound');
});
test('形の正しくないノートと線は断る', async () => {
  const id = await addVideo(1);
  const image = { id: 'b', kind: 'image', file: `${crypto.randomUUID()}.png`, ratio: 0.5, timeSec: null, caption: '', ink: [] as unknown };
  const pen = { tool: 'pen', color: '#e0263c', width: 6, points: [[0, 0]] };
  for (const blocks of [
    'x', [null], [{ id: 'a', kind: 'video' }], [{ id: 'a', kind: 'text' }], [{ id: '', kind: 'text', text: '' }],
    [{ id: 'a', kind: 'text', text: '' }, { id: 'a', kind: 'text', text: '' }],
    [{ ...image, file: '../../.env' }], [{ ...image, ratio: 0 }], [{ ...image, timeSec: -1 }], [{ ...image, caption: 1 }],
    ...['x', [null], [{ ...pen, tool: 'spray' }], [{ ...pen, color: '"/><script>' }], [{ ...pen, width: 7 }], [{ ...pen, points: [] }],
      [{ ...pen, points: [[0]] }], [{ ...pen, points: [[1001, 0]] }], [{ ...pen, points: [[0, 502]] }]].map(ink => [{ ...image, ink }]),
  ]) await bad(api.saveNote(id, 0, blocks as never));
  expect((await api.note(id)).rev).toBe(0);
});
