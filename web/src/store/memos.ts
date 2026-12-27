import type { Memo } from '../../../shared/types.ts';
import { ApiError } from '../errors.ts';
import { add, write, type LibraryDb, type Tx } from './db.ts';
import { needVideo } from './videos.ts';

export type MemoInput = Pick<Memo, 'timeSec' | 'body'>;

/** 時刻順。時刻のないメモは動画全体へのメモとして先頭に置く */
export const listMemos = async (db: LibraryDb, videoId: number): Promise<Memo[]> =>
  (await db.getAllFromIndex('memos', 'videoId', videoId)).sort((a, b) => (a.timeSec ?? -1) - (b.timeSec ?? -1) || a.id - b.id);

export const createMemo = (db: LibraryDb | Tx, videoId: number, m: MemoInput, now: Date): Promise<Memo> => write(db, async tx => {
  await needVideo(tx, videoId);
  const at = now.toISOString();
  const row = { videoId, timeSec: m.timeSec, body: m.body, createdAt: at, updatedAt: at };
  return { ...row, id: await add(tx, 'memos', row) };
});

export const updateMemo = (db: LibraryDb | Tx, id: number, patch: Partial<MemoInput>, now: Date): Promise<Memo> => write(db, async tx => {
  const old = await tx.objectStore('memos').get(id);
  if (!old) throw new ApiError('notFound', 'メモが見つかりません');
  const next = { ...old, ...patch, updatedAt: now.toISOString() };
  await tx.objectStore('memos').put(next);
  return next;
});

export const deleteMemo = (db: LibraryDb | Tx, id: number) => write(db, tx => tx.objectStore('memos').delete(id));
