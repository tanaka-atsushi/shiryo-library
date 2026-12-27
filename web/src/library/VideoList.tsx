import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import type { Video } from '../../../shared/types.ts';
import { STATUS, displayName, formatTime } from '../format.ts';
import { TimeRail } from './TimeRail.tsx';

const PAGE = 200;

export function VideoList(p: {
  videos: Video[]; sortable: boolean; selected: number | null; checked: Set<number>;
  onSelect: (id: number) => void; onCheck: (id: number) => void; empty: string;
}) {
  const [limit, setLimit] = useState(PAGE);
  if (!p.videos.length) return <p className="empty">{p.empty}</p>;
  return (
    <ul className="items">
      {p.videos.slice(0, limit).map(v => (
        <VideoItem key={v.id} video={v} sortable={p.sortable} current={p.selected === v.id} checked={p.checked.has(v.id)}
          onSelect={() => p.onSelect(v.id)} onCheck={() => p.onCheck(v.id)} />
      ))}
      {p.videos.length > limit && (
        <li><button className="second more" onClick={() => setLimit(limit + PAGE)}>残り{p.videos.length - limit}本を表示</button></li>
      )}
    </ul>
  );
}

function VideoItem({ video: v, ...p }: {
  video: Video; sortable: boolean; current: boolean; checked: boolean; onSelect: () => void; onCheck: () => void;
}) {
  // 並べ替えできない一覧でも、テーマへのドラッグはできるようにする
  const s = useSortable({ id: v.id, disabled: { draggable: false, droppable: !p.sortable } });
  return (
    <li ref={s.setNodeRef} className={`item${s.isDragging ? ' dragging' : ''}`} data-current={p.current}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      onPointerDown={s.listeners?.onPointerDown as React.PointerEventHandler | undefined}>
      <span className="side">
        <input type="checkbox" aria-label={`選択 ${displayName(v)}`} checked={p.checked} onChange={p.onCheck} />
        <button ref={s.setActivatorNodeRef} className="grip" {...s.attributes} {...s.listeners}
          aria-label={p.sortable ? 'ドラッグまたは矢印キーで並べ替え' : 'ドラッグしてテーマへ入れる'}>⠿</button>
      </span>
      <button className="open" aria-current={p.current} onClick={p.onSelect}>
        <Thumb video={v} />
        <span className="info">
          <strong>{displayName(v)}</strong>
          <span className="meta">
            {v.meta && <span>{v.meta.channelTitle}</span>}
            <span>{STATUS[v.status]}</span>
            {v.unavailable && <span className="warn">利用不可</span>}
            {v.memoCount > 0 && <span>メモ{v.memoCount}件</span>}
            {v.hasNote && <span>ノートあり</span>}
            {v.tags.map(t => <span key={t}>#{t}</span>)}
          </span>
          <TimeRail durationSec={v.meta?.durationSec ?? null} positionSec={v.positionSec} marks={v.memoTimes} />
        </span>
      </button>
    </li>
  );
}

export function Thumb({ video: { meta } }: { video: Video }) {
  return (
    <span className="thumb">
      {meta?.thumbnailUrl && <img src={meta.thumbnailUrl} alt="" loading="lazy" draggable={false} />}
      {meta?.durationSec != null && <b>{formatTime(meta.durationSec)}</b>}
    </span>
  );
}
