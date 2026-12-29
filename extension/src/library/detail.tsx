import { useState } from 'react';
import type { Theme, Video, VideoStatus } from '../shared/types.ts';
import type { VideoPatch } from '../api.ts';
import { STATUS } from '../format.ts';
import { inTree } from './ThemeNav.tsx';
import { MemoPanel } from '../memo/MemoPanel.tsx';
import { NoteEditor, type Leaving } from '../note/NoteEditor.tsx';

/** 動画の詳細を出す部品が受け取るもの */
export type DetailProps = {
  video: Video; themes: Theme[]; allTags: string[];
  onPatch: (patch: VideoPatch) => void; onTags: (tags: string[]) => void;
  onError: (e: unknown) => void; onMemos: () => void;
  onJoinTheme: (id: number) => void; onLeaveTheme: (id: number) => void; onRefresh: () => void; onDelete: () => void;
  leaving: Leaving; openLink: (url: string) => void;
};

export const GONE = 'この動画は、非公開になったか削除されています。自分で付けたタグ、メモ、学びノートは残ります。';

/** 視聴状況、テーマ、タグ */
export function Properties(p: DetailProps) {
  return (
    <div className="props">
      <select aria-label="視聴状況" value={p.video.status} onChange={e => p.onPatch({ status: e.target.value as VideoStatus })}>
        {Object.entries(STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <Labels {...p} />
    </div>
  );
}

/** テーマとタグ */
export function Labels({ video: v, ...p }: Pick<DetailProps, 'video' | 'themes' | 'allTags' | 'onTags' | 'onJoinTheme' | 'onLeaveTheme'>) {
  const [tag, setTag] = useState('');
  const others = inTree(p.themes).filter(t => !v.themeIds.includes(t.id));
  return (
    <>
      {p.themes.filter(t => v.themeIds.includes(t.id)).map(t => (
        <span className="tag" key={t.id}>{t.name}
          <button aria-label={`テーマ「${t.name}」から外す`} onClick={() => p.onLeaveTheme(t.id)}>×</button></span>
      ))}
      {v.tags.map(t => (
        <span className="tag" key={t}>#{t}
          <button aria-label={`タグ「${t}」を外す`} onClick={() => p.onTags(v.tags.filter(x => x !== t))}>×</button></span>
      ))}
      {others.length > 0 && (
        <select aria-label="テーマに入れる" value="" onChange={e => p.onJoinTheme(Number(e.target.value))}>
          <option value="" disabled>テーマに入れる</option>
          {others.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      )}
      <form onSubmit={e => { e.preventDefault(); if (tag.trim()) { p.onTags([...v.tags, tag.trim()]); setTag(''); } }}>
        <input className="tag-input" aria-label="タグを追加" placeholder="タグを追加" list="all-tags" maxLength={100}
          value={tag} onChange={e => setTag(e.target.value)} />
        <datalist id="all-tags">{p.allTags.map(t => <option key={t} value={t} />)}</datalist>
      </form>
    </>
  );
}

/** 時刻メモと学びノート */
export function Writing({ video: v, goTo, ...p }: DetailProps & { goTo: (sec: number) => void }) {
  return (
    <div>
      <MemoPanel videoId={v.id} durationSec={v.meta?.durationSec} positionSec={v.positionSec} goTo={goTo} onChanged={p.onMemos} />
      <h3>学びノート</h3>
      <NoteEditor videoId={v.id} hasNote={v.hasNote} leaving={p.leaving} openLink={p.openLink} onChanged={p.onMemos} />
    </div>
  );
}
