import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Note, NoteBlock } from '../../shared/types.ts';
import { transaction } from '../db.ts';
import { UserError } from '../errors.ts';

/** ほかのタブなどで先に保存されていて、上書きすると内容が消える */
export class RevConflict extends UserError {
  constructor() { super('別のタブでこのノートが更新されました', 'conflict', 409); }
}

export function getNote(db: DatabaseSync, videoId: number): Note {
  const row = db.prepare('SELECT rev, blocks, updated_at AS updatedAt FROM notes WHERE video_id = ?').get(videoId) as
    { rev: number; blocks: string; updatedAt: string } | undefined;
  if (!row) return { videoId, rev: 0, blocks: [{ id: randomUUID(), kind: 'text', text: '' }], updatedAt: '' };
  return { videoId, ...row, blocks: JSON.parse(row.blocks) };
}

export function saveNote(db: DatabaseSync, videoId: number, baseRev: number, blocks: NoteBlock[], now: Date): Note {
  return transaction(db, () => {
    const { rev } = getNote(db, videoId);
    if (rev !== baseRev) throw new RevConflict();
    db.prepare(`INSERT INTO notes (video_id, rev, blocks, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (video_id) DO UPDATE SET rev = excluded.rev, blocks = excluded.blocks, updated_at = excluded.updated_at`)
      .run(videoId, rev + 1, JSON.stringify(blocks), now.toISOString());
    return getNote(db, videoId);
  });
}

/** どれかのノートで使っている画像のファイル名 */
export function usedImages(db: DatabaseSync): Set<string> {
  const rows = db.prepare(`SELECT DISTINCT b.value ->> 'file' AS file FROM notes n, json_each(n.blocks) b WHERE b.value ->> 'kind' = 'image'`).all();
  return new Set(rows.map(r => r.file as string));
}
