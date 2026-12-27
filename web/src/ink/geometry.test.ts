import type { Stroke } from '../../../shared/types.ts';
import { hitStroke, toImagePoint } from './geometry.ts';

const rect = (width: number, height: number, left = 0, top = 0) => ({ left, top, width, height });
const line = (...points: Stroke['points']): Stroke => ({ tool: 'pen', color: '#111111', width: 6, points });

test('表示の大きさが違っても同じ位置になる', () =>
  expect(toImagePoint(50, 25, rect(100, 50), .5)).toEqual(toImagePoint(500, 250, rect(1000, 500), .5)));
test('横幅を1000とし、表示の位置を差し引く', () => expect(toImagePoint(60, 45, rect(100, 50, 10, 20), .5)).toEqual([500, 250]));
test('画像の外へはみ出した分は、端に止める', () => {
  expect(toImagePoint(-9, -9, rect(100, 50), .5)).toEqual([0, 0]);
  expect(toImagePoint(999, 999, rect(100, 50), .5)).toEqual([1000, 500]);
});
test('点と点の間に触れても消せる', () => expect(hitStroke([50, 0], line([0, 0], [100, 0]))).toBe(true));
test('線の太さと余裕の分だけ外れても当たり、それより遠ければ当たらない', () => {
  expect(hitStroke([50, 10], line([0, 0], [100, 0]))).toBe(true);
  expect(hitStroke([50, 12], line([0, 0], [100, 0]))).toBe(false);
  expect(hitStroke([120, 0], line([0, 0], [100, 0]))).toBe(false);
});
test('点だけの書き込みも消せる', () => expect(hitStroke([3, 3], line([0, 0]))).toBe(true));
