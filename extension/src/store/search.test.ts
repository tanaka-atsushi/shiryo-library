import 'fake-indexeddb/auto';
import type { LibraryDb } from './db.ts';
import { NOW, daysAgo, freshDb, metaAt, mixedDoc, pictureNode, vid } from '../testing.ts';
import { createMemo, deleteMemo, updateMemo } from './memos.ts';
import { announceToAll } from './changes.ts';
import { saveNote } from './notes.ts';
import { prepareSearch, searchVideos } from './search.ts';
import { insertVideo, listVideos, putMeta, setTags, updateVideo } from './videos.ts';

let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); });
afterEach(() => { vi.restoreAllMocks(); db.close(); });
async function add(n: number, title: string, at = NOW) {
  const { id } = await insertVideo(db, { youtubeId: vid(n), sourceUrl: '' }, NOW);
  await putMeta(db, id, metaAt(at, { title, channelTitle: '投稿者' }));
  return id;
}
const memo = (id: number, body: string, timeSec: number | null = null) => createMemo(db, id, { timeSec, body }, NOW);
const note = (id: number, ...parts: Parameters<typeof mixedDoc>) => saveNote(db, id, 0, mixedDoc(...parts), NOW);
const find = async (q: string) => searchVideos(db, await listVideos(db, NOW), q, NOW);
const ids = async (q: string) => (await find(q)).map(f => f.videoId).sort();

test('2文字の語で題名とメモの両方を探し、メモで見つけたら該当箇所を返す', async () => {
  const a = await add(1, '統計学の基礎'), b = await add(2, '数学'); await add(3, '料理');
  await memo(b, '統計の実例', 80);
  expect(new Map((await find('統計')).map(f => [f.videoId, f.hit]))).toEqual(new Map([[a, null], [b, { kind: 'memo', text: '統計の実例', timeSec: 80 }]]));
});
test('別々の欄にあっても、すべての語を含めば出す', async () => {
  const a = await add(1, '統計学'); await add(2, '統計だけ'); await memo(a, '偏差値とは', 5);
  expect(await find(' 統計　偏差値 ')).toEqual([{ videoId: a, hit: { kind: 'memo', text: '偏差値とは', timeSec: 5 } }]);
});
test('全角と半角、大文字と小文字を区別しない', async () => {
  const a = await add(1, 'Excelの使い方'), b = await add(2, 'ﾃﾞｰﾀ分析');
  expect(await ids('ｅｘｃｅｌ')).toEqual([a]); expect(await ids('データ')).toEqual([b]);
});
test('% や _ は普通の文字として探す', async () => {
  const a = await add(1, '100%わかる'); await add(2, '1000本'); expect(await ids('100%')).toEqual([a]); expect(await ids('_')).toEqual([]);
});
test('ノートは行ごとに探し、書式の途中で分かれた語も見つける', async () => {
  const a = await add(1, 'x');
  await note(a, '概要', { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '左右', marks: [{ type: 'bold' }] }, { type: 'text', text: '対称の形' }] }] }] }, pictureNode('x.png'), '');
  expect(await find('左右対称')).toEqual([{ videoId: a, hit: { kind: 'note', text: '左右対称の形', timeSec: null } }]);
  expect(await ids('概要 対称')).toEqual([a]);
});
test('自分用の名前、タグ、投稿者でも見つかる', async () => {
  const a = await add(1, 'x'); await updateVideo(db, a, { customName: '復習用' }); await setTags(db, a, ['重要']);
  for (const q of ['復習', '重要', '投稿者', 'x 重要']) expect(await find(q)).toEqual([{ videoId: a, hit: null }]);
});
test('期限切れの題名では見つからない', async () => { await add(1, '古い題名', daysAgo(31)); expect(await ids('古い題名')).toEqual([]); });
test('画面を開いたまま期限を過ぎた題名でも、見つからない', async () => {
  await add(1, '古い題名', daysAgo(29));
  expect(await searchVideos(db, await listVideos(db, NOW), '古い', new Date(NOW.getTime() + 2 * 86_400_000))).toEqual([]);
});
test('長い文章では、一致した行の前後だけを返す', async () => {
  const a = await add(1, 'x'); await note(a, `前の行\n${'あ'.repeat(200)}分散${'い'.repeat(200)}\n後の行`);
  const { text } = (await find('分散'))[0]!.hit!;
  expect(text).toMatch(/^…あ+分散い+…$/); expect(text.length).toBeLessThan(90);
});
test('変わりがなければ、メモとノートを読み直さない。先に読んでおくこともできる', async () => {
  const a = await add(1, 'x'); await memo(a, '統計の実例', 80); await note(a, '偏差値とは');
  const list = await listVideos(db, NOW), read = vi.spyOn(IDBObjectStore.prototype, 'getAll');
  await prepareSearch(db); expect(read).toHaveBeenCalledTimes(2);
  expect(await searchVideos(db, list, '統計', NOW)).toHaveLength(1); expect(await searchVideos(db, list, '偏差値', NOW)).toHaveLength(1);
  expect(read).toHaveBeenCalledTimes(2);
});
test('メモとノートの追加、直し、削除が、すぐ次の検索に出る', async () => {
  const a = await add(1, 'x'); expect(await ids('統計')).toEqual([]);
  const { id } = await memo(a, '統計'); expect(await ids('統計')).toEqual([a]);
  await updateMemo(db, id, { body: '分散' }, NOW); expect(await ids('統計')).toEqual([]); expect(await ids('分散')).toEqual([a]);
  await deleteMemo(db, id); expect(await ids('分散')).toEqual([]);
  await note(a, '偏差値'); expect(await ids('偏差値')).toEqual([a]);
});
test('読んでいる間の変更も、次の検索に出る', async () => {
  const a = await add(1, 'x'), reading = prepareSearch(db);
  await memo(a, '統計'); await reading; expect(await ids('統計')).toEqual([a]);
});
test('ほかの画面で変わったら読み直す', async () => {
  const a = await add(1, 'x'); expect(await ids('統計')).toEqual([]);
  // 別の画面での書き込みの代わりに、この画面の知らせを通さずに書き、ほかの画面からの知らせだけを送る
  await db.add('memos', { videoId: a, timeSec: null, body: '統計', createdAt: '', updatedAt: '' } as never);
  announceToAll(); await vi.waitFor(async () => expect(await ids('統計')).toEqual([a]));
});
test('読めなかったら、次の検索で読み直す', async () => {
  const a = await add(1, 'x'); await memo(a, '統計');
  vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => { throw new Error('だめ'); });
  await expect(prepareSearch(db)).rejects.toThrow('だめ'); expect(await ids('統計')).toEqual([a]);
});
test('空なら何も返さない', async () => { await add(1, 'x'); expect(await find(' 　')).toEqual([]); });
