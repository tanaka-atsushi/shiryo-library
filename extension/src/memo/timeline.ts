import type { Memo } from '../shared/types.ts';

/** 線の上の目印。atは、左端を0、右端を1とした場所 */
export type Mark = { at: number; memos: Memo[] };
/** 目印どうしがこれより近いと重なって押せないので、1つにまとめる */
const APART = 22;

/** 線が表す長さ（秒）。動画の長さが分からなければ、knownの時刻がすべて収まる長さにする */
export function lengthOf(durationSec: number | null | undefined, known: number[]): number {
  const last = Math.max(0, ...known);
  return durationSec ? Math.max(durationSec, last) : Math.max(60, last) * 1.1;
}

/** 時刻順のメモを、幅widthの線の上の目印にする */
export function marksOf(memos: Memo[], length: number, width: number): Mark[] {
  const marks: Mark[] = [];
  for (const m of memos) {
    if (m.timeSec === null) continue;
    const at = m.timeSec / length, last = marks.at(-1);
    if (last && (at - last.at) * width < APART) last.memos.push(m); else marks.push({ at, memos: [m] });
  }
  return marks;
}
