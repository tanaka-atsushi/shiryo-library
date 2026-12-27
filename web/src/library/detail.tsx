import { useState, type ReactNode } from 'react';
import type { Theme, Video, VideoStatus } from '../../../shared/types.ts';
import type { VideoPatch } from '../api.ts';
import { STATUS } from '../format.ts';
import { MemoPanel } from '../memo/MemoPanel.tsx';
import { NoteEditor, type Leaving } from '../note/NoteEditor.tsx';
import { Title } from '../player/Title.tsx';

export type Tab = 'note' | 'memo';
/** 動画の詳細を出す部品が受け取るもの */
export type DetailProps = {
  video: Video; themes: Theme[]; allTags: string[];
  onPatch: (patch: VideoPatch) => void; onTags: (tags: string[]) => void;
  onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; onMemos: () => void;
  onLeaveTheme: (id: number) => void; onRefresh: () => void; onDelete: () => void;
  tab: Tab; onTab: (tab: Tab) => void; wide: boolean; onWide: (wide: boolean) => void; leaving: Leaving;
};

export const GONE = 'この動画は、非公開になったか削除されています。自分で付けた名前、タグ、メモは残ります。';

/** 題名と投稿者。childrenは同じ行の後ろに並べる */
export function Heading({ video: v, onSaved, onPatch, children }: Pick<DetailProps, 'video' | 'onSaved' | 'onPatch'> & { children?: ReactNode }) {
  return (
    <>
      <Title video={v} onRename={customName => { onSaved({ customName }); onPatch({ customName }); }} />
      <p className="meta">
        {v.customName && v.meta && <span>元の題名: {v.meta.title}</span>}
        {v.meta && <span>{v.meta.channelTitle}</span>}
        {children}
      </p>
    </>
  );
}

/** 視聴状況、テーマ、タグ */
export function Properties({ video: v, ...p }: DetailProps) {
  const [tag, setTag] = useState('');
  return (
    <div className="props">
      <select aria-label="視聴状況" value={v.status} onChange={e => p.onPatch({ status: e.target.value as VideoStatus })}>
        {Object.entries(STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      {p.themes.filter(t => v.themeIds.includes(t.id)).map(t => (
        <span className="tag" key={t.id}>{t.name}
          <button aria-label={`テーマ「${t.name}」から外す`} onClick={() => p.onLeaveTheme(t.id)}>×</button></span>
      ))}
      {v.tags.map(t => (
        <span className="tag" key={t}>#{t}
          <button aria-label={`タグ「${t}」を外す`} onClick={() => p.onTags(v.tags.filter(x => x !== t))}>×</button></span>
      ))}
      <form onSubmit={e => { e.preventDefault(); if (tag.trim()) { p.onTags([...v.tags, tag.trim()]); setTag(''); } }}>
        <input className="tag-input" aria-label="タグを追加" placeholder="タグを追加" list="all-tags" maxLength={100}
          value={tag} onChange={e => setTag(e.target.value)} />
        <datalist id="all-tags">{p.allTags.map(t => <option key={t} value={t} />)}</datalist>
      </form>
    </div>
  );
}

/** 学びノートと時刻メモ。childrenはタブの右に並べる */
export function Writing({ video: v, children, getTime, goTo, onInk, ...p }: DetailProps & {
  getTime: () => number | null; goTo: (sec: number) => void; onInk: () => void; children?: ReactNode;
}) {
  return (
    <div>
      <div className="tabs">
        <div role="tablist" aria-label="書く場所">
          <button role="tab" aria-selected={p.tab === 'note'} onClick={() => p.onTab('note')}>学びノート</button>
          <button role="tab" aria-selected={p.tab === 'memo'} onClick={() => p.onTab('memo')}>時刻メモ{v.memoCount > 0 && ` ${v.memoCount}件`}</button>
        </div>
        {children}
      </div>
      {/* 書きかけを残すため、隠すだけにする */}
      <div hidden={p.tab !== 'note'}>
        <NoteEditor videoId={v.id} hasNote={v.hasNote} leaving={p.leaving} getTime={getTime} goTo={goTo} onChanged={p.onMemos}
          onShow={() => p.onTab('note')} onInk={onInk} />
      </div>
      <div hidden={p.tab !== 'memo'}><MemoPanel videoId={v.id} goTo={goTo} onChanged={p.onMemos} getTime={getTime} /></div>
      <button className="quiet danger-text" onClick={p.onDelete}>この動画を削除</button>
    </div>
  );
}
