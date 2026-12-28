import { useState } from 'react';
import type { Theme, Video, VideoStatus } from '../shared/types.ts';
import type { VideoPatch } from '../api.ts';
import { STATUS } from '../format.ts';
import { MemoPanel } from '../memo/MemoPanel.tsx';
import { NoteEditor, type Leaving } from '../note/NoteEditor.tsx';
import { Title } from './Title.tsx';

/** 動画の詳細を出す部品が受け取るもの */
export type DetailProps = {
  video: Video; themes: Theme[]; allTags: string[];
  onPatch: (patch: VideoPatch) => void; onTags: (tags: string[]) => void;
  onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; onMemos: () => void;
  onLeaveTheme: (id: number) => void; onRefresh: () => void; onDelete: () => void;
  /** 時刻メモの一覧を開いているか */
  memoList: boolean; onMemoList: (open: boolean) => void; leaving: Leaving; openLink: (url: string) => void;
};

export const GONE = 'この動画は、非公開になったか削除されています。自分で付けた名前、タグ、メモは残ります。';

/** 題名と投稿者 */
export function Heading({ video: v, onSaved, onPatch }: Pick<DetailProps, 'video' | 'onSaved' | 'onPatch'>) {
  return (
    <>
      <Title video={v} onRename={customName => { onSaved({ customName }); onPatch({ customName }); }} />
      <p className="meta">
        {v.customName && v.meta && <span>元の題名: {v.meta.title}</span>}
        {v.meta && <span>{v.meta.channelTitle}</span>}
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

/** 時刻メモと学びノート */
export function Writing({ video: v, goTo, ...p }: DetailProps & { goTo: (sec: number) => void }) {
  return (
    <div>
      <MemoPanel videoId={v.id} durationSec={v.meta?.durationSec} positionSec={v.positionSec} goTo={goTo} onChanged={p.onMemos}
        list={p.memoList} onList={p.onMemoList} />
      <h3>学びノート</h3>
      <NoteEditor videoId={v.id} hasNote={v.hasNote} leaving={p.leaving} openLink={p.openLink} onChanged={p.onMemos} />
      <button className="quiet danger-text" onClick={p.onDelete}>この動画を削除</button>
    </div>
  );
}
