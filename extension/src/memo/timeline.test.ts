import type { Memo } from '../shared/types.ts';
import { lengthOf, marksOf } from './timeline.ts';

const memo = (id: number, timeSec: number | null): Memo => ({ id, videoId: 1, timeSec, body: '', createdAt: '', updatedAt: '' });
const ids = (list: Memo[], length: number, width: number) => marksOf(list, length, width).map(m => [m.at, m.memos.map(x => x.id)]);

test('時刻のあるメモを、長さに合わせた場所へ置く', () => {
  expect(ids([memo(1, null), memo(2, 0), memo(3, 300), memo(4, 600)], 600, 600)).toEqual([[0, [2]], [0.5, [3]], [1, [4]]]);
});
test('重なる目印は1つにまとめ、幅が広がれば分かれる', () => {
  const near = [memo(1, 100), memo(2, 110), memo(3, 200)];
  expect(ids(near, 600, 600)).toEqual([[100 / 600, [1, 2]], [200 / 600, [3]]]);
  expect(ids(near, 600, 3000)).toHaveLength(3);
});
test('近いメモが続いても、1つの目印にどこまでもつながらない', () => {
  expect(ids([0, 15, 30, 45].map((t, i) => memo(i, t)), 600, 600)).toEqual([[0, [0, 1]], [30 / 600, [2, 3]]]);
});
test('長さは動画に合わせ、分からなければ、知っている時刻が収まる長さにする', () => {
  expect(lengthOf(600, [10, 90])).toBe(600);
  expect(lengthOf(600, [700])).toBe(700); // 動画より後ろのメモも、線の中に置く
  expect(lengthOf(null, [100])).toBeCloseTo(110);
  expect(lengthOf(0, [])).toBeCloseTo(66); // 生放送は長さが0になる
});
