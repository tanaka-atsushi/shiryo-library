import 'fake-indexeddb/auto';
import type { LibraryDb } from './db.ts';
import { NOW, freshDb, daysAgo, metaAt, textDoc, vid } from '../testing.ts';
import { createMemo } from './memos.ts';
import { saveNote } from './notes.ts';
import { addToTheme, createTheme } from './themes.ts';
import {
  addTags, deleteVideo, getVideo, insertVideo, listVideos, markUnavailable, putMeta, reorderVideos, setTags, updateVideo,
} from './videos.ts';

let db: LibraryDb;
const add = async (n: number) => await insertVideo(db, { youtubeId: vid(n), sourceUrl: `https://youtu.be/${vid(n)}` }, NOW);
beforeEach(async () => { db = await freshDb(); for (const n of [1, 2, 3]) await add(n); });
afterEach(() => db.close());

test('同じ動画は増えない', async () => {
  expect(await add(4)).toEqual({ id: 4, created: true });
  expect(await add(4)).toEqual({ id: 4, created: false });
  expect(await listVideos(db, NOW)).toHaveLength(4);
});
test('登録の新しい順に並ぶ', async () => expect((await listVideos(db, NOW)).map(v => v.id)).toEqual([3, 2, 1]));
test('全体の順番を変えられ、新しい動画は先頭に入る', async () => {
  await reorderVideos(db, [1, 3, 2]);
  expect((await listVideos(db, NOW)).map(v => v.id)).toEqual([1, 3, 2]);
  await add(4);
  expect((await listVideos(db, NOW)).map(v => v.id)).toEqual([4, 1, 3, 2]);
});
test('未整理だけを並べ替えても、ほかの動画の位置は変わらない', async () => {
  const t = (await createTheme(db, '研究', null)).id; await addToTheme(db, t, [2]);
  await reorderVideos(db, [1, 3]);
  expect((await listVideos(db, NOW, { themeId: 'none' })).map(v => v.id)).toEqual([1, 3]);
  expect((await listVideos(db, NOW)).map(v => v.id)).toEqual([1, 2, 3]);
});
test('ない動画や重複が混じっても順番を壊さない', async () => {
  await reorderVideos(db, [99, 1, 1, 3]);
  expect((await listVideos(db, NOW)).map(v => v.id)).toEqual([1, 2, 3]);
});
test('利用不可でも自分のデータは残る', async () => {
  await putMeta(db, 1, metaAt(NOW));
  await updateVideo(db, 1, { customName: '自分の名前', status: 'watching', positionSec: 12 });
  await markUnavailable(db, 1);
  expect(await getVideo(db, 1, NOW)).toMatchObject({ meta: null, unavailable: true, customName: '自分の名前', status: 'watching', positionSec: 12 });
});
test('情報を取り直せたら利用不可を解く', async () => {
  await markUnavailable(db, 1); await putMeta(db, 1, metaAt(NOW));
  expect(await getVideo(db, 1, NOW)).toMatchObject({ unavailable: false, meta: { title: '題名', embeddable: true, durationSec: 600 } });
});
test('30日を過ぎた情報は返さない', async () => {
  await putMeta(db, 1, metaAt(daysAgo(29))); await putMeta(db, 2, metaAt(daysAgo(31)));
  expect((await getVideo(db, 1, NOW))!.meta).not.toBeNull();
  expect((await getVideo(db, 2, NOW))!.meta).toBeNull();
});
test('視聴状況、タグ、テーマで絞り込む', async () => {
  await updateVideo(db, 1, { status: 'watched' }); await addTags(db, [1, 2], ['重要']);
  const t = (await createTheme(db, '研究', null)).id; await addToTheme(db, t, [2]);
  const ids = async (f: Parameters<typeof listVideos>[2]) => (await listVideos(db, NOW, f)).map(v => v.id);
  expect(await ids({ status: 'watched' })).toEqual([1]);
  expect(await ids({ tag: '重要' })).toEqual([2, 1]);
  expect(await ids({ tag: '重要', themeId: t })).toEqual([2]);
});
test('タグは前後の空白と重複を除き、置き換えられる', async () => {
  await setTags(db, 1, [' 入門 ', '入門', '', '重要']);
  expect((await getVideo(db, 1, NOW))!.tags).toEqual(['入門', '重要']);
  await addTags(db, [1], ['追加']);
  expect((await getVideo(db, 1, NOW))!.tags).toEqual(['入門', '追加', '重要']);
  await setTags(db, 1, []);
  expect((await getVideo(db, 1, NOW))!.tags).toEqual([]);
});
test('タグは1本に100個まで。すでに超えている動画では、減らすことだけできる', async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
  await setTags(db, 1, many(100));
  await expect(addTags(db, [2, 1], ['もう1つ'])).rejects.toThrow('100個まで');
  expect((await getVideo(db, 2, NOW))!.tags).toEqual([]); // 途中まで付けたものも取り消す
  await expect(setTags(db, 2, many(101))).rejects.toThrow('100個まで');
  await addTags(db, [1], ['t0']);
  await db.put('videos', { ...(await db.get('videos', 1))!, tags: many(103) });
  await setTags(db, 1, many(102));
  expect((await getVideo(db, 1, NOW))!.tags).toHaveLength(102);
});
test('削除すると、ひも付く行も消える', async () => {
  await putMeta(db, 1, metaAt(NOW)); await setTags(db, 1, ['a']);
  const t = (await createTheme(db, '研究', null)).id; await addToTheme(db, t, [1]);
  await createMemo(db, 1, { timeSec: 1, body: 'x' }, NOW); await saveNote(db, 1, 0, textDoc(''), NOW);
  await deleteVideo(db, 1);
  expect(await getVideo(db, 1, NOW)).toBeNull();
  expect(await Promise.all((['meta', 'themeVideos', 'memos', 'notes'] as const).map(s => db.count(s)))).toEqual([0, 0, 0, 0]);
});
test('同じ動画を2つの画面から同時に足しても、1本になる', async () => {
  const r = await Promise.all([add(9), add(9)]);
  expect(r.map(x => x.created).sort()).toEqual([false, true]);
  expect(r[0].id).toBe(r[1].id);
});
test('並べ替えと追加が重なっても、どちらも残る', async () => {
  await Promise.all([reorderVideos(db, [1, 2, 3]), add(4), updateVideo(db, 2, { positionSec: 5 })]);
  expect((await listVideos(db, NOW)).map(v => [v.id, v.positionSec])).toEqual([[4, 0], [1, 0], [2, 5], [3, 0]]);
});
test('消えた動画には、何も書き足さない', async () => {
  await deleteVideo(db, 1);
  await putMeta(db, 1, metaAt(NOW)); await markUnavailable(db, 1); await addTags(db, [1], ['x']);
  await expect(updateVideo(db, 1, { positionSec: 5 })).rejects.toMatchObject({ code: 'notFound' });
  expect([await db.count('videos'), await db.count('meta')]).toEqual([2, 0]);
});
