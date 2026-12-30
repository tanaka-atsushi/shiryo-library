import 'fake-indexeddb/auto';
import type { LibraryDb } from './db.ts';
import { NOW, freshDb, vid } from '../testing.ts';
import {
  addToTheme, createTheme, deleteTheme, listThemes, moveTheme, removeFromTheme, reorderTheme, updateTheme,
} from './themes.ts';
import { getVideo, insertVideo, listVideos } from './videos.ts';

let db: LibraryDb, t1: number, t2: number;
const ids = async (themeId: number | 'none') => (await listVideos(db, NOW, { themeId })).map(v => v.id);
beforeEach(async () => {
  db = await freshDb();
  for (const n of [1, 2, 3]) await insertVideo(db, { youtubeId: vid(n), sourceUrl: 'u' }, NOW);
  t1 = (await createTheme(db, '研究', null)).id; t2 = (await createTheme(db, 'デザイン', null)).id;
});
afterEach(() => db.close());

test('テーマごとに別の順番を持つ', async () => {
  await addToTheme(db, t1, [1, 2, 3]); await addToTheme(db, t2, [1, 2, 3]); await reorderTheme(db, t2, [3, 1, 2]);
  expect(await ids(t1)).toEqual([1, 2, 3]);
  expect(await ids(t2)).toEqual([3, 1, 2]);
});
test('同じテーマへ2回入れても増えず、順番も変わらない', async () => {
  await addToTheme(db, t1, [1, 2]); await addToTheme(db, t1, [1]);
  expect(await ids(t1)).toEqual([1, 2]);
});
test('絞り込み中の並べ替えでは、見えていない動画の位置を変えない', async () => {
  await addToTheme(db, t1, [1, 2, 3]); await reorderTheme(db, t1, [3, 1]);
  expect(await ids(t1)).toEqual([3, 2, 1]);
});
test('未整理はどのテーマにもない動画', async () => {
  await addToTheme(db, t1, [1]);
  expect((await ids('none')).sort()).toEqual([2, 3]);
  await removeFromTheme(db, t1, [1]);
  expect(await ids('none')).toHaveLength(3);
});
test('テーマを消しても動画は残る', async () => {
  await addToTheme(db, t1, [1]); await deleteTheme(db, t1);
  expect(await getVideo(db, 1, NOW)).not.toBeNull();
});
test('親テーマを消すと子テーマは最上位へ移る', async () => {
  const child = (await createTheme(db, '統計', t1)).id;
  await deleteTheme(db, t1);
  expect((await listThemes(db)).find(t => t.id === child)!.parentId).toBeNull();
});
test('テーマを並べ替えられる。子だけを入れ替えても、ほかのテーマの順番は変わらず、新しいテーマは最後に入る', async () => {
  const names = async () => (await listThemes(db)).map(t => t.name);
  const a = (await createTheme(db, '統計', t1)).id, b = (await createTheme(db, '実験', t1)).id;
  await moveTheme(db, t2, null, [t2, t1]); expect(await names()).toEqual(['デザイン', '研究', '統計', '実験']);
  await moveTheme(db, b, t1, [b, a]); expect(await names()).toEqual(['デザイン', '研究', '実験', '統計']);
  await createTheme(db, '最後', null); expect((await names()).at(-1)).toBe('最後');
});
test('子を別の親の、決めた位置へ移せる。できない移動では、何も変えない', async () => {
  const a = (await createTheme(db, '統計', t1)).id, b = (await createTheme(db, '配色', t2)).id, c = (await createTheme(db, '余白', t2)).id;
  const inside = async (id: number) => (await listThemes(db)).filter(t => t.parentId === id).map(t => t.name);
  await moveTheme(db, a, t2, [b, a, c]);
  expect(await inside(t2)).toEqual(['配色', '統計', '余白']); expect(await inside(t1)).toEqual([]);
  const before = await listThemes(db);
  await expect(moveTheme(db, a, b, [a])).rejects.toThrow('テーマは2階層までです');
  await expect(moveTheme(db, a, 99, [a])).rejects.toThrow('テーマが見つかりません');
  expect(await listThemes(db)).toEqual(before);
});
test('3階層目は作れない', async () => {
  const child = (await createTheme(db, '統計', t1)).id;
  await expect(createTheme(db, '孫', child)).rejects.toThrow('テーマは2階層までです');
  await expect(updateTheme(db, t1, { parentId: t2 })).rejects.toThrow('テーマは2階層までです');
  await expect(updateTheme(db, t2, { parentId: t2 })).rejects.toThrow('テーマは2階層までです');
});
test('空の名前は使えない', async () => await expect(createTheme(db, '  ', null)).rejects.toThrow('テーマの名前を入れてください'));
test('一覧に本数が付き、名前を変えられる', async () => {
  await addToTheme(db, t1, [1, 2]); await updateTheme(db, t1, { name: '調査' });
  expect((await listThemes(db))[0]).toEqual({ id: t1, name: '調査', parentId: null, position: 0, videoCount: 2 });
});
test('消えた動画はテーマに入れない', async () => {
  await addToTheme(db, t1, [1, 99]);
  expect(await db.count('themeVideos')).toBe(1);
});
test('ないテーマには入れられない', async () => await expect(addToTheme(db, 99, [1])).rejects.toThrow('テーマが見つかりません'));
