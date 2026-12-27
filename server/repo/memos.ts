import type { DatabaseSync } from 'node:sqlite';
import type { Memo } from '../../shared/types.ts';
import { transaction } from '../db.ts';
import { UserError } from '../errors.ts';

export type MemoInput = Pick<Memo, 'timeSec' | 'body'>;
const SELECT = `SELECT id, video_id AS videoId, time_sec AS timeSec, body, created_at AS createdAt, updated_at AS updatedAt FROM memos`;

/** 時刻順。時刻のないメモは動画全体へのメモとして先頭に置く */
export const listMemos = (db: DatabaseSync, videoId: number): Memo[] =>
  (db.prepare(`${SELECT} WHERE video_id = ? ORDER BY time_sec, id`).all(videoId) as unknown as Memo[]).map(m => ({ ...m }));

function getMemo(db: DatabaseSync, id: number): Memo {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as unknown as Memo | undefined;
  if (!row) throw new UserError('メモが見つかりません', 'notFound', 404);
  return { ...row };
}

export function createMemo(db: DatabaseSync, videoId: number, m: MemoInput, now: Date): Memo {
  const at = now.toISOString();
  const { lastInsertRowid } = db.prepare('INSERT INTO memos (video_id, time_sec, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(videoId, m.timeSec, m.body, at, at);
  return getMemo(db, Number(lastInsertRowid));
}

export function updateMemo(db: DatabaseSync, id: number, patch: Partial<MemoInput>, now: Date): Memo {
  return transaction(db, () => {
    const m = { ...getMemo(db, id), ...patch };
    db.prepare('UPDATE memos SET time_sec = ?, body = ?, updated_at = ? WHERE id = ?').run(m.timeSec, m.body, now.toISOString(), id);
    return getMemo(db, id);
  });
}

export function deleteMemo(db: DatabaseSync, id: number) {
  db.prepare('DELETE FROM memos WHERE id = ?').run(id);
}
