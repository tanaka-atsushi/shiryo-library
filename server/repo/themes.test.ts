import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../db.ts';
import { NOW, vid } from '../testing.ts';
import {
  addToTheme, createTheme, deleteTheme, listThemes, removeFromTheme, reorderTheme, updateTheme,
} from './themes.ts';
import { getVideo, insertVideo, listVideos } from './videos.ts';

let db: DatabaseSync, t1: number, t2: number;
const ids = (themeId: number | 'none') => listVideos(db, NOW, { themeId }).map(v => v.id);
beforeEach(() => {
  db = openDb(':memory:');
  for (const n of [1, 2, 3]) insertVideo(db, { youtubeId: vid(n), sourceUrl: 'u' }, NOW);
  t1 = createTheme(db, '研究', null).id; t2 = createTheme(db, 'デザイン', null).id;
});
afterEach(() => db.close());

test('テーマごとに別の順番を持つ', () => {
  addToTheme(db, t1, [1, 2, 3]); addToTheme(db, t2, [1, 2, 3]); reorderTheme(db, t2, [3, 1, 2]);
  expect(ids(t1)).toEqual([1, 2, 3]);
  expect(ids(t2)).toEqual([3, 1, 2]);
});
test('同じテーマへ2回入れても増えず、順番も変わらない', () => {
  addToTheme(db, t1, [1, 2]); addToTheme(db, t1, [1]);
  expect(ids(t1)).toEqual([1, 2]);
});
test('絞り込み中の並べ替えでは、見えていない動画の位置を変えない', () => {
  addToTheme(db, t1, [1, 2, 3]); reorderTheme(db, t1, [3, 1]);
  expect(ids(t1)).toEqual([3, 2, 1]);
});
test('未整理はどのテーマにもない動画', () => {
  addToTheme(db, t1, [1]);
  expect(ids('none').sort()).toEqual([2, 3]);
  removeFromTheme(db, t1, [1]);
  expect(ids('none')).toHaveLength(3);
});
test('テーマを消しても動画は残る', () => {
  addToTheme(db, t1, [1]); deleteTheme(db, t1);
  expect(getVideo(db, 1, NOW)).not.toBeNull();
});
test('親テーマを消すと子テーマは最上位へ移る', () => {
  const child = createTheme(db, '統計', t1).id;
  deleteTheme(db, t1);
  expect(listThemes(db).find(t => t.id === child)!.parentId).toBeNull();
});
test('3階層目は作れない', () => {
  const child = createTheme(db, '統計', t1).id;
  expect(() => createTheme(db, '孫', child)).toThrow('テーマは2階層までです');
  expect(() => updateTheme(db, t1, { parentId: t2 })).toThrow('テーマは2階層までです');
  expect(() => updateTheme(db, t2, { parentId: t2 })).toThrow('テーマは2階層までです');
});
test('空の名前は使えない', () => expect(() => createTheme(db, '  ', null)).toThrow('テーマの名前を入れてください'));
test('一覧に本数が付き、名前を変えられる', () => {
  addToTheme(db, t1, [1, 2]); updateTheme(db, t1, { name: '調査' });
  expect(listThemes(db)[0]).toEqual({ id: t1, name: '調査', parentId: null, position: 0, videoCount: 2 });
});
