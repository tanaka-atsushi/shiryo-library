import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import type { Memo } from '../shared/types.ts';
import { formatTime } from '../format.ts';
import { marksOf } from './timeline.ts';
import type { Loop } from '../youtubeTab.ts';

type Props = {
  /** 時刻順のメモ */
  memos: Memo[]; length: number;
  /** 今の再生位置か、前回見た所。分からなければnull */
  position: number | null;
  loop: Loop | null;
  /** 中身を出しているメモ */
  shown: number[];
  /** 直している途中のメモか */
  isDraft: (id: number) => boolean;
  /** xは、線を囲む枠の左端からの距離 */
  onHover: (ids: number[], x: number) => void; onLeave: () => void;
  onPress: (ids: number[], x: number) => void; onSeek: (sec: number) => void;
};

/** 動画の長さを表す線。メモのある時刻に目印を置く */
export function Timeline({ memos, length, position, loop, shown, isDraft, ...p }: Props) {
  const line = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [pointed, setPointed] = useState<number | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(() => { if (line.current?.clientWidth) setWidth(line.current.clientWidth); });
    watch.observe(line.current!);
    return () => watch.disconnect();
  }, []);

  // 終わりを決めるまでは、今の再生位置までを示す
  const [from, to] = loop ? [loop.from, loop.to ?? position ?? loop.from].sort((a, b) => a - b) as [number, number] : [0, 0];
  const whole = memos.filter(m => m.timeSec === null);
  const secOf = (e: MouseEvent) => {
    const box = line.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - box.left) / (box.width || 1))) * length;
  };
  const left = (at: number) => line.current!.offsetLeft + at * line.current!.clientWidth;
  /** 目印と「全体」に共通の動き */
  const mark = (list: Memo[], x: () => number) => {
    const ids = list.map(m => m.id);
    return {
      type: 'button' as const, 'aria-expanded': ids.some(id => shown.includes(id)),
      onMouseEnter: () => { setPointed(null); p.onHover(ids, x()); }, onMouseLeave: p.onLeave,
      // 押したときや、窓を行き来したときのカーソルでは出さない
      onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) p.onHover(ids, x()); },
      onClick: (e: MouseEvent) => { e.stopPropagation(); p.onPress(ids, x()); },
    };
  };
  return (
    <div className="timeline">
      {whole.length > 0 && <button className="whole-mark" {...mark(whole, () => 0)}>全体{whole.length > 1 && ` ${whole.length}`}</button>}
      <div className="line" ref={line} onClick={e => p.onSeek(Math.floor(secOf(e)))}
        onMouseMove={e => setPointed(e.target instanceof Element && e.target.closest('.mark') ? null : secOf(e))} onMouseLeave={() => setPointed(null)}>
        {position !== null && <i style={{ width: `${position / length * 100}%` }} />}
        {loop && <span className={loop.to === null ? 'band buffering' : 'band'} role="img" style={{ left: `${(from + to) / 2 / length * 100}%`, width: `${(to - from) / length * 100}%` }}
          aria-label={`${loop.to === null ? 'ループにする区間' : 'ループ中の区間'} ${formatTime(from)}から${formatTime(to)}`} />}
        {position !== null && (
          <span className="playhead" role="img" aria-label={`再生位置 ${formatTime(position)}`} style={{ left: `${position / length * 100}%` }} />
        )}
        {pointed !== null && <span className="pointed" style={{ left: `clamp(24px, ${pointed / length * 100}%, calc(100% - 24px))` }}>{formatTime(pointed)}</span>}
        {marksOf(memos, length, width).map(({ at, memos: list }) => (
          <button key={list[0]!.id} className={list.some(m => isDraft(m.id)) ? 'mark draft' : 'mark'} style={{ left: `${at * 100}%` }} {...mark(list, () => left(at))}
            aria-label={`${formatTime(list[0]!.timeSec!)}のメモ${list.length > 1 ? `など${list.length}件` : ''}${list.some(m => isDraft(m.id)) ? '（直しかけ）' : ''}`}>
            {list.length > 1 && list.length}
          </button>
        ))}
      </div>
    </div>
  );
}
