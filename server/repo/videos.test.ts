import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../db.ts';
import { NOW, daysAgo, metaAt, vid } from '../testing.ts';
import { addToTheme, createTheme } from './themes.ts';
import {
  addTags, deleteVideo, getVideo, insertVideo, listVideos, markUnavailable, putMeta, reorderVideos, setTags, updateVideo,
} from './videos.ts';

let db: DatabaseSync;
const add = (n: number) => insertVideo(db, { youtubeId: vid(n), sourceUrl: `https://youtu.be/${vid(n)}` }, NOW);
beforeEach(() => { db = openDb(':memory:'); [1, 2, 3].forEach(add); });
afterEach(() => db.close());

test('同じ動画は増えない', () => {
  expect(add(4)).toEqual({ id: 4, created: true });
  expect(add(4)).toEqual({ id: 4, created: false });
  expect(listVideos(db, NOW)).toHaveLength(4);
});
test('登録の新しい順に並ぶ', () => expect(listVideos(db, NOW).map(v => v.id)).toEqual([3, 2, 1]));
test('全体の順番を変えられ、新しい動画は先頭に入る', () => {
  reorderVideos(db, [1, 3, 2]);
  expect(listVideos(db, NOW).map(v => v.id)).toEqual([1, 3, 2]);
  add(4);
  expect(listVideos(db, NOW).map(v => v.id)).toEqual([4, 1, 3, 2]);
});
test('未整理だけを並べ替えても、ほかの動画の位置は変わらない', () => {
  const t = createTheme(db, '研究', null).id; addToTheme(db, t, [2]);
  reorderVideos(db, [1, 3]);
  expect(listVideos(db, NOW, { themeId: 'none' }).map(v => v.id)).toEqual([1, 3]);
  expect(listVideos(db, NOW).map(v => v.id)).toEqual([1, 2, 3]);
});
test('ない動画や重複が混じっても順番を壊さない', () => {
  reorderVideos(db, [99, 1, 1, 3]);
  expect(listVideos(db, NOW).map(v => v.id)).toEqual([1, 2, 3]);
});
test('利用不可でも自分のデータは残る', () => {
  putMeta(db, 1, metaAt(NOW));
  updateVideo(db, 1, { customName: '自分の名前', status: 'watching', positionSec: 12 });
  markUnavailable(db, 1);
  expect(getVideo(db, 1, NOW)).toMatchObject({ meta: null, unavailable: true, customName: '自分の名前', status: 'watching', positionSec: 12 });
});
test('情報を取り直せたら利用不可を解く', () => {
  markUnavailable(db, 1); putMeta(db, 1, metaAt(NOW));
  expect(getVideo(db, 1, NOW)).toMatchObject({ unavailable: false, meta: { title: '題名', embeddable: true, durationSec: 600 } });
});
test('30日を過ぎた情報は返さない', () => {
  putMeta(db, 1, metaAt(daysAgo(29))); putMeta(db, 2, metaAt(daysAgo(31)));
  expect(getVideo(db, 1, NOW)!.meta).not.toBeNull();
  expect(getVideo(db, 2, NOW)!.meta).toBeNull();
});
test('視聴状況、タグ、テーマで絞り込む', () => {
  updateVideo(db, 1, { status: 'watched' }); addTags(db, [1, 2], ['重要']);
  const t = createTheme(db, '研究', null).id; addToTheme(db, t, [2]);
  const ids = (f: Parameters<typeof listVideos>[2]) => listVideos(db, NOW, f).map(v => v.id);
  expect(ids({ status: 'watched' })).toEqual([1]);
  expect(ids({ tag: '重要' })).toEqual([2, 1]);
  expect(ids({ tag: '重要', themeId: t })).toEqual([2]);
});
test('タグは前後の空白と重複を除き、置き換えられる', () => {
  setTags(db, 1, [' 入門 ', '入門', '', '重要']);
  expect(getVideo(db, 1, NOW)!.tags).toEqual(['入門', '重要']);
  addTags(db, [1], ['追加']);
  expect(getVideo(db, 1, NOW)!.tags).toEqual(['入門', '追加', '重要']);
  setTags(db, 1, []);
  expect(getVideo(db, 1, NOW)!.tags).toEqual([]);
});
test('削除すると、ひも付く行も消える', () => {
  putMeta(db, 1, metaAt(NOW)); setTags(db, 1, ['a']);
  deleteVideo(db, 1);
  expect(getVideo(db, 1, NOW)).toBeNull();
  expect(db.prepare('SELECT (SELECT count(*) FROM video_meta) + (SELECT count(*) FROM video_tags) AS n').get()).toEqual({ n: 0 });
});
