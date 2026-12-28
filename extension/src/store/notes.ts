import { emptyDoc, filesIn, isFilled, type NoteDoc } from '../shared/noteDoc.ts';
import type { Note } from '../shared/types.ts';
import { ApiError } from '../errors.ts';
import { write, type LibraryDb, type Tx } from './db.ts';
import { needVideo } from './videos.ts';

export const getNote = async (db: LibraryDb, videoId: number): Promise<Note> =>
  await db.get('notes', videoId) ?? { videoId, rev: 0, doc: emptyDoc(), updatedAt: '' };

/** 外した画像に日時を付け、戻した画像からは取る。長く使った画像も、外した直後に片付けられないようにする */
async function markUnused(tx: Tx, before: Set<string>, after: Set<string>, now: Date) {
  const images = tx.objectStore('images');
  for (const file of new Set([...before, ...after])) {
    if (before.has(file) && after.has(file)) continue;
    const row = await images.get(file), unusedSince = after.has(file) ? undefined : now.toISOString();
    if (row && row.unusedSince !== unusedSince) await images.put({ ...row, unusedSince });
  }
}

/** ほかの画面で先に保存されていれば、上書きせずに断る */
export const saveNote = (db: LibraryDb | Tx, videoId: number, baseRev: number, doc: NoteDoc, now: Date): Promise<Note> => write(db, async tx => {
  const video = await needVideo(tx, videoId);
  const old = await tx.objectStore('notes').get(videoId), rev = old?.rev ?? 0;
  if (rev !== baseRev) throw new ApiError('conflict', '別の画面でこのノートが更新されました');
  const note = { videoId, rev: rev + 1, doc, updatedAt: now.toISOString() };
  await tx.objectStore('notes').put(note);
  await markUnused(tx, old ? filesIn(old.doc) : new Set(), filesIn(doc), now);
  // 一覧のたびに全部のノートを読まなくて済むよう、書いてあるかどうかを動画の側にも持つ
  const hasNote = isFilled(doc);
  if (hasNote !== video.hasNote) await tx.objectStore('videos').put({ ...video, hasNote });
  return note;
});

/** どれかのノートで使っている画像のファイル名 */
export async function usedImages(db: LibraryDb | Tx): Promise<Set<string>> {
  const notes = 'objectStore' in db ? await db.objectStore('notes').getAll() : await db.getAll('notes');
  return new Set(notes.flatMap(n => [...filesIn(n.doc)]));
}
