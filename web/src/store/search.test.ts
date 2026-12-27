import 'fake-indexeddb/auto';
import type { NoteBlock } from '../../../shared/types.ts';
import type { LibraryDb } from './db.ts';
import { NOW, daysAgo, freshDb, metaAt, vid } from '../testing.ts';
import { createMemo } from './memos.ts';
import { saveNote } from './notes.ts';
import { searchVideos } from './search.ts';
import { insertVideo, listVideos, putMeta, setTags, updateVideo } from './videos.ts';

let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); });
afterEach(() => db.close());
async function add(n: number, title: string, at = NOW) {
  const { id } = await insertVideo(db, { youtubeId: vid(n), sourceUrl: '' }, NOW);
  await putMeta(db, id, metaAt(at, { title, channelTitle: '投稿者' }));
  return id;
}
const memo = (id: number, body: string, timeSec: number | null = null) => createMemo(db, id, { timeSec, body }, NOW);
const note = (id: number, ...blocks: Partial<NoteBlock>[]) => saveNote(db, id, 0, blocks.map((b, i) =>
  ({ id: String(i), ...(b.kind === 'image' ? { file: 'x.png', ratio: 1, timeSec: null, caption: '', ink: [] } : { kind: 'text' }), ...b }) as NoteBlock), NOW);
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
test('画像の説明も探し、時刻を返す', async () => {
  const a = await add(1, 'x'); await note(a, { kind: 'text', text: '概要' }, { kind: 'image', caption: '左右対称の形', timeSec: 388 });
  expect(await find('左右対称')).toEqual([{ videoId: a, hit: { kind: 'note', text: '左右対称の形', timeSec: 388 } }]);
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
  const a = await add(1, 'x'); await note(a, { kind: 'text', text: `前の行\n${'あ'.repeat(200)}分散${'い'.repeat(200)}\n後の行` });
  const { text } = (await find('分散'))[0]!.hit!;
  expect(text).toMatch(/^…あ+分散い+…$/); expect(text.length).toBeLessThan(90);
});
test('空なら何も返さない', async () => { await add(1, 'x'); expect(await find(' 　')).toEqual([]); });
