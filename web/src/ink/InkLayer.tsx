import { memo } from 'react';
import type { Stroke } from '../../../shared/types.ts';

// 1点だけの線も、丸い点として見えるようにする
const path = (points: Stroke['points']) => `M${points.map(p => p.join(' ')).join('L')}${points.length === 1 ? 'l.1 0' : ''}`;
const Line = memo(({ stroke: s }: { stroke: Stroke }) => <path className={s.tool} d={path(s.points)} stroke={s.color} strokeWidth={s.width} />);

/** 画像に重ねる書き込み。画像と同じ大きさの枠の中に置く */
export function InkLayer({ strokes, ratio }: { strokes: Stroke[]; ratio: number }) {
  return (
    <svg className="ink" viewBox={`0 0 1000 ${1000 * ratio}`} preserveAspectRatio="none" aria-hidden="true">
      {strokes.map((s, i) => <Line key={i} stroke={s} />)}
    </svg>
  );
}
