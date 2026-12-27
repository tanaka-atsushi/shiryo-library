import type { Video } from '../../../shared/types.ts';
import { sampleVideo } from '../sample.ts';
import { sortVideos, type SortKey } from './sort.ts';

const make = (id: number, title: string, publishedAt: string, durationSec: number | null, createdAt: string, over: Partial<Video> = {}): Video =>
  ({ ...sampleVideo, id, createdAt, meta: { ...sampleVideo.meta!, title, publishedAt, durationSec }, ...over });
const list = [
  make(1, '第10回', '2026-03-01T00:00:00Z', 300, '2026-12-01T00:00:00Z'),
  make(2, '第2回', '2026-01-01T00:00:00Z', null, '2026-12-03T00:00:00Z'),
  make(3, 'あいさつ', '2026-02-01T00:00:00Z', 60, '2026-12-02T00:00:00Z'),
  make(4, '', '', null, '2026-12-02T00:00:00Z', { meta: null, unavailable: true }),
];
const ids = (key: SortKey, videos = list) => sortVideos(videos, key).map(v => v.id);

test('自分の順番では何も変えない', () => expect(ids('manual')).toEqual([1, 2, 3, 4]));
test('題名順は数字を大きさで比べ、題名のない動画を最後に置く', () => expect(ids('title')).toEqual([3, 2, 1, 4]));
test('題名順は自分用の名前を優先する', () =>
  expect(ids('title', [list[0], { ...list[3], customName: 'あ' }])).toEqual([4, 1]));
test('公開日順は、不明な動画をどちらでも最後に置く', () => {
  expect(ids('publishedNew')).toEqual([1, 3, 2, 4]);
  expect(ids('publishedOld')).toEqual([2, 3, 1, 4]);
});
test('長さ順は、不明な動画をどちらでも最後に置く', () => {
  expect(ids('short')).toEqual([3, 1, 2, 4]);
  expect(ids('long')).toEqual([1, 3, 2, 4]);
});
test('追加日順は、同時に追加した動画も登録の順でそろえる', () => {
  expect(ids('addedNew')).toEqual([2, 4, 3, 1]);
  expect(ids('addedOld')).toEqual([1, 3, 4, 2]);
});
test('元の並びを書き換えない', () => { ids('title'); expect(list.map(v => v.id)).toEqual([1, 2, 3, 4]); });
