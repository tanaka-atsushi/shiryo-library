import 'fake-indexeddb/auto';
import type { LibraryDb } from './db.ts';
import { NOW, freshDb, vid } from '../testing.ts';
import { createMemo, deleteMemo, listMemos, updateMemo } from './memos.ts';
import { getVideo, insertVideo } from './videos.ts';

let db: LibraryDb;
const LATER = new Date(NOW.getTime() + 60_000);
beforeEach(async () => { db = await freshDb(); await insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => db.close());

test('時刻順、時刻なしは先頭', async () => {
  for (const timeSec of [90, null, 10]) await createMemo(db, 1, { timeSec, body: 'x' }, NOW);
  expect((await listMemos(db, 1)).map(m => m.timeSec)).toEqual([null, 10, 90]);
  expect(await getVideo(db, 1, NOW)).toMatchObject({ memoTimes: [10, 90], memoCount: 3 });
});
test('本文と時刻を別々に直せる', async () => {
  const m = await createMemo(db, 1, { timeSec: 10, body: '定義' }, NOW);
  expect(await updateMemo(db, m.id, { body: '定義2' }, LATER)).toEqual({ ...m, body: '定義2', updatedAt: LATER.toISOString() });
  expect(await updateMemo(db, m.id, { timeSec: null }, LATER)).toMatchObject({ timeSec: null, body: '定義2' });
});
test('削除でき、ないメモは直せない', async () => {
  const m = await createMemo(db, 1, { timeSec: 10, body: 'x' }, NOW);
  await deleteMemo(db, m.id);
  expect(await listMemos(db, 1)).toEqual([]);
  await expect(updateMemo(db, m.id, { body: 'y' }, NOW)).rejects.toThrow('見つかりません');
});
test('同時に2件のメモを足しても、両方残る', async () => {
  await Promise.all(['a', 'b'].map(body => createMemo(db, 1, { timeSec: null, body }, NOW)));
  expect((await listMemos(db, 1)).map(m => m.body)).toEqual(['a', 'b']);
});
test('ない動画へのメモは断り、残さない', async () => {
  await expect(createMemo(db, 99, { timeSec: null, body: 'x' }, NOW)).rejects.toMatchObject({ code: 'notFound' });
  expect(await db.count('memos')).toBe(0);
});
