import { useReducer, useRef } from 'react';
import type { Stroke } from '../../../shared/types.ts';
import { distance, hitStroke, type Point } from './geometry.ts';

/** 書き込みの線と履歴。1回のドラッグを1つの操作として数え、終わるたびにonChangeへ渡す */
export function useInk(initial: Stroke[], onChange: (strokes: Stroke[]) => void = () => {}) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const s = useRef({
    strokes: initial, undo: [] as Stroke[][], redo: [] as Stroke[][],
    before: null as Stroke[] | null, drawing: false, // beforeは、今の操作を始める前の線
  }).current;

  const put = (next: Stroke[]) => { s.before ??= s.strokes; s.strokes = next; redraw(); };
  function end() {
    s.drawing = false;
    if (!s.before) return;
    s.undo.push(s.before);
    s.redo = [];
    s.before = null;
    redraw();
    onChange(s.strokes);
  }
  function step(from: Stroke[][], to: Stroke[][]) {
    const next = from.pop();
    if (!next) return;
    to.push(s.strokes);
    s.strokes = next;
    redraw();
    onChange(next);
  }
  return {
    strokes: s.strokes, canUndo: s.undo.length > 0 || !!s.before, canRedo: s.redo.length > 0 && !s.before,
    begin(style: Omit<Stroke, 'points'>, point: Point) {
      end();
      s.drawing = true;
      put([...s.strokes, { ...style, points: [point] }]);
    },
    /** straightなら、始点と今の位置だけの直線にする */
    extend(point: Point, straight = false) {
      if (!s.drawing) return;
      const line = s.strokes.at(-1)!;
      if (!straight && distance(line.points.at(-1)!, point) < 1) return;
      put([...s.strokes.slice(0, -1), { ...line, points: straight ? [line.points[0]!, point] : [...line.points, point] }]);
    },
    eraseAt(point: Point) {
      const left = s.strokes.filter(x => !hitStroke(point, x));
      if (left.length < s.strokes.length) put(left);
    },
    end,
    undo() { end(); step(s.undo, s.redo); },
    redo() { end(); step(s.redo, s.undo); },
    clear() { end(); if (s.strokes.length) { put([]); end(); } },
  };
}
