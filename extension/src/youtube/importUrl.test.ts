import 'fake-indexeddb/auto';
import type { ImportResult } from '../shared/types.ts';
import type { LibraryDb } from '../store/db.ts';
import { importUrl, importVideos } from './importUrl.ts';
import { createTheme } from '../store/themes.ts';
import { getVideo, listVideos } from '../store/videos.ts';
import { NOW, freshDb, fakeClient, vid } from '../testing.ts';

const LIST = 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop';
const ONE = `https://youtu.be/${vid(1)}`;
const BOTH = `https://www.youtube.com/watch?v=${vid(1)}&list=PLabcdefghijklmnop`;
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => vid(a + i));
let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); });
afterEach(() => db.close());
const theme = async (name: string) => (await createTheme(db, name, null)).id;
const run = (url: string, yt: ReturnType<typeof fakeClient> | null = fakeClient(), themeId: number | null = null, choose?: 'video' | 'playlist') =>
  importUrl({ db, yt, now: () => NOW }, { url, themeId, choose }) as Promise<ImportResult>;

test('120本を全件取り込み、再実行で増えない', async () => {
  const pages = [range(0, 50), range(50, 100), range(100, 120)];
  expect(await run(LIST, fakeClient({ pages }))).toMatchObject({ added: 120, existing: 0, unavailable: 0, stopped: null });
  const again = fakeClient({ pages });
  expect(await run(LIST, again)).toMatchObject({ added: 0, existing: 120 });
  expect(again.asked).toEqual([]);
  expect(await listVideos(db, NOW)).toHaveLength(120);
});
test('ページをまたいで同じ動画が入っていても1本にする', async () => {
  const yt = fakeClient({ pages: [[vid(1), vid(1)], [vid(1), vid(2)]] });
  expect(await run(LIST, yt)).toMatchObject({ added: 2, existing: 0 });
});
test('非公開の動画は取得不可として数え、登録しない', async () => {
  const yt = fakeClient({ pages: [[vid(1), vid(2), vid(3)]], missing: [vid(2)] });
  expect(await run(LIST, yt)).toMatchObject({ added: 2, unavailable: 1 });
  expect(await listVideos(db, NOW)).toHaveLength(2);
});
test('テーマへはプレイリストの順に入る', async () => {
  const t = (await createTheme(db, '研究', null)).id;
  await run(LIST, fakeClient({ pages: [[vid(3), vid(1)], [vid(2)]] }), t);
  expect((await listVideos(db, NOW, { themeId: t })).map(v => v.youtubeId)).toEqual([vid(3), vid(1), vid(2)]);
});
test('登録済みならテーマへの所属だけを足す', async () => {
  const [t1, t2] = [await theme('研究'), await theme('デザイン')];
  await run(ONE, undefined, t1);
  expect(await run(ONE, undefined, t2)).toMatchObject({ added: 0, existing: 1 });
  expect(await listVideos(db, NOW)).toHaveLength(1);
  expect((await listVideos(db, NOW))[0].themeIds).toEqual([t1, t2]);
});
test('途中の枠切れでは取り込めた分を残す', async () => {
  const yt = fakeClient({ pages: [range(0, 50), range(50, 100)], failPage: { index: 1, reason: 'quota' } });
  expect(await run(LIST, yt)).toMatchObject({ added: 50, stopped: { reason: 'quota', resetAt: '2026-12-28T08:00:00.000Z' } });
  expect(await listVideos(db, NOW)).toHaveLength(50);
});
test('両方を含むURLは選択を求め、選んだ方だけを取り込む', async () => {
  const yt = () => fakeClient({ pages: [[vid(1), vid(2)]] });
  expect(await run(BOTH, yt())).toEqual({ needsChoice: true });
  expect(await run(BOTH, yt(), null, 'video')).toMatchObject({ added: 1 });
  expect(await run(BOTH, yt(), null, 'playlist')).toMatchObject({ added: 1, existing: 1 });
});
test('選んだ動画だけを、並び順のままテーマへ入れる。50本を超えても、途中で止まれば取り込めた分を残す', async () => {
  const t = await theme('研究'), add = (youtubeIds: string[], yt = fakeClient()) => importVideos({ db, yt, now: () => NOW }, { youtubeIds, themeId: t });
  expect(await add([vid(3), vid(1)], fakeClient({ missing: [vid(1)] }))).toMatchObject({ added: 1, unavailable: 1, stopped: null });
  expect(await add([vid(5), vid(3), vid(1)])).toMatchObject({ added: 2, existing: 1 });
  expect((await listVideos(db, NOW, { themeId: t })).map(v => v.youtubeId)).toEqual([vid(3), vid(5), vid(1)]);
  expect(await add(range(10, 130))).toMatchObject({ added: 120 });
  expect(await importVideos({ db, yt: null, now: () => NOW }, { youtubeIds: [vid(200)], themeId: null })).toMatchObject({ added: 0, stopped: { reason: 'login' } });
});
test('登録した動画に情報が付く', async () => {
  const { videoIds } = await run(ONE);
  expect((await getVideo(db, videoIds[0], NOW))!.meta).toMatchObject({ title: `題名 ${vid(1)}`, fetchedAt: NOW.toISOString() });
});
test('ログインしていなければ理由を返す', async () => expect(await run(ONE, null)).toMatchObject({ added: 0, stopped: { reason: 'login' } }));
test.each([
  ['https://www.youtube.com/@x', 'チャンネルの登録は次の段階で対応します。動画かプレイリストのURLを入れてください'],
  ['https://www.youtube.com/playlist?list=WL', '「後で見る」は読み取れません。通常のプレイリストへ移してください。高く評価した動画は「自分のプレイリスト」から選べます'],
  ['abc', 'YouTubeの動画かプレイリストのURLを入れてください'],
])('対応外 %s', async (url, message) => await expect(run(url)).rejects.toThrow(message));
test('ないテーマを指定したら、取り込む前に止める', async () => {
  await expect(run(ONE, undefined, 99)).rejects.toThrow('テーマが見つかりません');
  expect(await listVideos(db, NOW)).toHaveLength(0);
});
