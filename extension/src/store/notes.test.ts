import 'fake-indexeddb/auto';
import type { LibraryDb } from './db.ts';
import { NOW, freshDb, mixedDoc, pictureNode, textDoc as text, vid } from '../testing.ts';
import { getNote, saveNote, usedImages } from './notes.ts';
import { deleteVideo, getVideo, insertVideo } from './videos.ts';

let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); await insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => db.close());

test('まだ書いていないノートは、空の1行', async () =>
  expect(await getNote(db, 1)).toMatchObject({ videoId: 1, rev: 0, doc: text('') }));
test('保存するたびに版が進む', async () => {
  expect((await saveNote(db, 1, 0, text('A'), NOW)).rev).toBe(1);
  expect(await saveNote(db, 1, 1, text('B'), NOW)).toEqual({ videoId: 1, rev: 2, doc: text('B'), updatedAt: NOW.toISOString() });
  expect((await getVideo(db, 1, NOW))!.hasNote).toBe(true);
});
test('古い版からの保存は上書きしない', async () => {
  await saveNote(db, 1, 0, text('A'), NOW);
  await expect(saveNote(db, 1, 0, text('B'), NOW)).rejects.toMatchObject({ code: 'conflict' });
  expect((await getNote(db, 1)).doc).toEqual(text('A'));
});
test('使っている画像の一覧は、動画を消すと減る', async () => {
  await saveNote(db, 1, 0, mixedDoc(pictureNode('x.png'), ''), NOW);
  expect(await usedImages(db)).toEqual(new Set(['x.png']));
  await deleteVideo(db, 1);
  expect(await usedImages(db)).toEqual(new Set());
});
test('同じ版から2か所で同時に保存すると、片方だけが通る', async () => {
  const r = await Promise.allSettled([saveNote(db, 1, 0, text('A'), NOW), saveNote(db, 1, 0, text('B'), NOW)]);
  expect(r.map(x => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await getNote(db, 1)).rev).toBe(1);
});
test('空白だけのノートは、書いたことにしない', async () => {
  await saveNote(db, 1, 0, text('A'), NOW); await saveNote(db, 1, 1, text(' \n'), NOW);
  expect((await getVideo(db, 1, NOW))!.hasNote).toBe(false);
});
test('ない動画のノートは断る', async () => {
  await expect(saveNote(db, 99, 0, text('A'), NOW)).rejects.toMatchObject({ code: 'notFound' });
  expect(await db.count('notes')).toBe(0);
});
