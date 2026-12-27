import type { DatabaseSync } from 'node:sqlite';
import type { NoteBlock } from '../../shared/types.ts';
import { openDb } from '../db.ts';
import { NOW, vid } from '../testing.ts';
import { RevConflict, getNote, saveNote, usedImages } from './notes.ts';
import { deleteVideo, getVideo, insertVideo } from './videos.ts';

let db: DatabaseSync;
const text = (t: string): NoteBlock[] => [{ id: 'a', kind: 'text', text: t }];
beforeEach(() => { db = openDb(':memory:'); insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => db.close());

test('まだ書いていないノートは、空の文章1つ', () =>
  expect(getNote(db, 1)).toMatchObject({ videoId: 1, rev: 0, blocks: [{ kind: 'text', text: '' }] }));
test('保存するたびに版が進む', () => {
  expect(saveNote(db, 1, 0, text('A'), NOW).rev).toBe(1);
  expect(saveNote(db, 1, 1, text('B'), NOW)).toEqual({ videoId: 1, rev: 2, blocks: text('B'), updatedAt: NOW.toISOString() });
  expect(getVideo(db, 1, NOW)!.hasNote).toBe(true);
});
test('古い版からの保存は上書きしない', () => {
  saveNote(db, 1, 0, text('A'), NOW);
  expect(() => saveNote(db, 1, 0, text('B'), NOW)).toThrow(RevConflict);
  expect(getNote(db, 1).blocks).toEqual(text('A'));
});
test('使っている画像の一覧は、動画を消すと減る', () => {
  saveNote(db, 1, 0, [...text(''), { id: 'b', kind: 'image', file: 'x.png', ratio: 1, timeSec: null, caption: '', ink: [] }], NOW);
  expect(usedImages(db)).toEqual(new Set(['x.png']));
  deleteVideo(db, 1);
  expect(usedImages(db)).toEqual(new Set());
});
