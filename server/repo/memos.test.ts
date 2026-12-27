import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../db.ts';
import { NOW, vid } from '../testing.ts';
import { createMemo, deleteMemo, listMemos, updateMemo } from './memos.ts';
import { getVideo, insertVideo } from './videos.ts';

let db: DatabaseSync;
const LATER = new Date(NOW.getTime() + 60_000);
beforeEach(() => { db = openDb(':memory:'); insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => db.close());

test('時刻順、時刻なしは先頭', () => {
  for (const timeSec of [90, null, 10]) createMemo(db, 1, { timeSec, body: 'x' }, NOW);
  expect(listMemos(db, 1).map(m => m.timeSec)).toEqual([null, 10, 90]);
  expect(getVideo(db, 1, NOW)).toMatchObject({ memoTimes: [10, 90], memoCount: 3 });
});
test('本文と時刻を別々に直せる', () => {
  const m = createMemo(db, 1, { timeSec: 10, body: '定義' }, NOW);
  expect(updateMemo(db, m.id, { body: '定義2' }, LATER)).toEqual({ ...m, body: '定義2', updatedAt: LATER.toISOString() });
  expect(updateMemo(db, m.id, { timeSec: null }, LATER)).toMatchObject({ timeSec: null, body: '定義2' });
});
test('削除でき、ないメモは直せない', () => {
  const m = createMemo(db, 1, { timeSec: 10, body: 'x' }, NOW);
  deleteMemo(db, m.id);
  expect(listMemos(db, 1)).toEqual([]);
  expect(() => updateMemo(db, m.id, { body: 'y' }, NOW)).toThrow('見つかりません');
});
