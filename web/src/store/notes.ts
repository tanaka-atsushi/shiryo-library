import type { Note, NoteBlock } from '../../../shared/types.ts';
import { ApiError } from '../errors.ts';
import { write, type LibraryDb, type Tx } from './db.ts';
import { needVideo } from './videos.ts';

export const getNote = async (db: LibraryDb, videoId: number): Promise<Note> =>
  await db.get('notes', videoId) ?? { videoId, rev: 0, blocks: [{ id: crypto.randomUUID(), kind: 'text', text: '' }], updatedAt: '' };

/** ほかの画面で先に保存されていれば、上書きせずに断る */
export const saveNote = (db: LibraryDb | Tx, videoId: number, baseRev: number, blocks: NoteBlock[], now: Date): Promise<Note> => write(db, async tx => {
  const video = await needVideo(tx, videoId);
  const rev = (await tx.objectStore('notes').get(videoId))?.rev ?? 0;
  if (rev !== baseRev) throw new ApiError('conflict', '別の画面でこのノートが更新されました');
  const note = { videoId, rev: rev + 1, blocks, updatedAt: now.toISOString() };
  await tx.objectStore('notes').put(note);
  // 一覧のたびに全部のノートを読まなくて済むよう、書いてあるかどうかを動画の側にも持つ
  const hasNote = blocks.some(b => b.kind === 'image' || b.text.trim() !== '');
  if (hasNote !== video.hasNote) await tx.objectStore('videos').put({ ...video, hasNote });
  return note;
});

/** どれかのノートで使っている画像のファイル名 */
export async function usedImages(db: LibraryDb | Tx): Promise<Set<string>> {
  const notes = 'objectStore' in db ? await db.objectStore('notes').getAll() : await db.getAll('notes');
  return new Set(notes.flatMap(n => n.blocks).flatMap(b => b.kind === 'image' ? [b.file] : []));
}
