import type { Stroke } from '../../../shared/types.ts';

export type Point = [number, number];
type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

const clamp = (n: number, max: number) => Math.round(Math.max(0, Math.min(max, n)) * 10) / 10;

/** 画面上の位置を、横幅を1000とした画像の中の位置に直す。ratioは高さ÷幅 */
export const toImagePoint = (clientX: number, clientY: number, r: Rect, ratio: number): Point =>
  [clamp((clientX - r.left) / r.width * 1000, 1000), clamp((clientY - r.top) / r.height * 1000 * ratio, 1000 * ratio)];

export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 点pと、aからbまでの線との距離 */
function toSegment(p: Point, a: Point, b: Point): number {
  const x = b[0] - a[0], y = b[1] - a[1], len = x * x + y * y;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / len)) : 0;
  return distance(p, [a[0] + t * x, a[1] + t * y]);
}

export const hitStroke = (point: Point, s: Stroke, radius = 8): boolean =>
  s.points.some((a, i) => toSegment(point, a, s.points[i + 1] ?? a) < s.width / 2 + radius);
