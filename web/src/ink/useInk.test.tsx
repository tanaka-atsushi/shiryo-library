// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { Stroke } from '../../../shared/types.ts';
import { useInk } from './useInk.ts';

type P = [number, number];
const pen = { tool: 'pen' as const, color: '#111111', width: 6 };
const a: Stroke = { ...pen, points: [[0, 0], [100, 0]] }, b: Stroke = { ...pen, points: [[0, 300], [100, 300]] };
const onA: P = [50, 0], onB: P = [50, 300], empty: P = [500, 150];
const onChange = vi.fn();
let hook: any;
const ink = () => hook.result.current as ReturnType<typeof useInk>;
const start = (initial: Stroke[] = []) => { hook = renderHook(() => useInk(initial, onChange)); };
const drag = (points: P[], { shift = false } = {}) => {
  act(() => ink().begin(pen, points[0]!));
  for (const p of points.slice(1)) act(() => ink().extend(p, shift));
  act(() => ink().end());
};
const draw = (s: Stroke) => drag(s.points);
const erase = (...points: P[]) => { for (const p of points) act(() => ink().eraseAt(p)); act(() => ink().end()); };
const undo = () => act(() => ink().undo()), redo = () => act(() => ink().redo()), clear = () => act(() => ink().clear());
beforeEach(() => { onChange.mockClear(); start(); });

test('描いた線が残り、終わるたびに1度知らせる', () => {
  draw(a); expect(ink().strokes).toEqual([a]);
  expect(onChange.mock.calls).toEqual([[[a]]]);
});
test('消しゴムは触れた線だけを消す', () => { draw(a); draw(b); erase(onA); expect(ink().strokes).toEqual([b]); });
test('1回のドラッグで消した線は、1度で戻る', () => { draw(a); draw(b); erase(onA, empty, onB); expect(ink().strokes).toEqual([]); undo(); expect(ink().strokes).toEqual([a, b]); });
test('すべて消しても元に戻せる', () => { draw(a); draw(b); clear(); undo(); expect(ink().strokes).toEqual([a, b]); });
test('元に戻し、やり直せる', () => {
  draw(a); undo(); expect([ink().strokes, ink().canUndo, ink().canRedo]).toEqual([[], false, true]);
  redo(); expect([ink().strokes, ink().canUndo, ink().canRedo]).toEqual([[a], true, false]);
  expect(onChange).toHaveBeenLastCalledWith([a]);
});
test('戻した後に描くと、やり直しは消える', () => { draw(a); undo(); draw(b); expect(ink().canRedo).toBe(false); });
test('Shiftを押すと始点と終点だけの直線になる', () => {
  drag([[0, 0], [5, 9], [10, 0]], { shift: true }); expect(ink().strokes[0]!.points).toEqual([[0, 0], [10, 0]]);
});
test('何も消さなければ履歴を増やさない', () => { erase(empty); clear(); expect(ink().canUndo).toBe(false); expect(onChange).not.toHaveBeenCalled(); });
test('前に描いた線も、消して戻せる', () => { start([a]); erase(onA); expect(ink().strokes).toEqual([]); undo(); expect(ink().strokes).toEqual([a]); });
test('ほとんど動いていない点は増やさない', () => { drag([[0, 0], [0.3, 0], [0.6, 0], [5, 0]]); expect(ink().strokes[0]!.points).toEqual([[0, 0], [5, 0]]); });
test('描いている途中で戻しても、続きの動きで壊れない', () => {
  act(() => ink().begin(pen, [0, 0])); act(() => ink().extend([50, 0])); undo(); act(() => ink().extend([90, 0])); act(() => ink().end());
  expect(ink().strokes).toEqual([]);
});
