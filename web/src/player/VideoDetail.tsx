import { useEffect, useRef, useState } from 'react';
import type { Theme, Video, VideoStatus } from '../../../shared/types.ts';
import type { VideoPatch } from '../api.ts';
import { STATUS } from '../format.ts';
import { Thumb } from '../library/VideoList.tsx';
import { MemoPanel } from '../memo/MemoPanel.tsx';
import { NoteEditor, type Leaving } from '../note/NoteEditor.tsx';
import { Controls } from './Controls.tsx';
import { Player, type PlayerHandle, type PlayerProblem } from './Player.tsx';
import { Title } from './Title.tsx';
import { useFullscreen } from './useFullscreen.ts';
import { usePlayback } from './usePlayback.ts';

const PROBLEMS: Record<PlayerProblem, string> = {
  blocked: 'この動画は、投稿者の設定によりアプリ内で再生できません。',
  gone: 'この動画は、非公開になったか削除されています。自分で付けた名前、タグ、メモは残ります。',
  offline: 'プレイヤーを読み込めませんでした。ネット接続を確かめてください。',
  other: 'この動画を再生できませんでした。',
};

export type Tab = 'note' | 'memo';

export function VideoDetail({ video: v, ...p }: {
  video: Video; themes: Theme[]; allTags: string[];
  onPatch: (patch: VideoPatch) => void; onTags: (tags: string[]) => void;
  onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; onMemos: () => void;
  onLeaveTheme: (id: number) => void; onRefresh: () => void; onDelete: () => void;
  tab: Tab; onTab: (tab: Tab) => void; wide: boolean; onWide: (wide: boolean) => void; leaving: Leaving;
}) {
  const [tag, setTag] = useState('');
  const player = useRef<PlayerHandle>(null);
  const [failed, setFailed] = useState<PlayerProblem | null>(null);
  const problem = v.unavailable ? 'gone' : v.meta?.embeddable === false ? 'blocked' : failed;
  const { stop, ...playback } = usePlayback(v, player, p.onSaved, p.onError);
  const stage = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreen(stage, p.onError);
  useEffect(() => { if (problem) fullscreen.exit(); }, [problem]); // 案内は全画面の外に出る
  /** その場面へ移る。アプリ内で再生できなければ、YouTubeをその位置で開く */
  function goTo(sec: number) {
    if (problem || !player.current) window.open(`https://www.youtube.com/watch?v=${v.youtubeId}&t=${sec}s`, '_blank', 'noopener');
    else { player.current.seek(sec); stage.current?.scrollIntoView?.({ block: 'nearest' }); }
  }
  const getTime = () => problem ? null : player.current?.getTime() ?? v.positionSec;
  const onYouTube = <a href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noopener">YouTubeで開く</a>;
  return (
    <main className="detail">
      <div>
        <div className="stage" ref={stage} data-bar={fullscreen.bar ? 'on' : 'off'} onMouseMove={fullscreen.onMouseMove}>
          {problem ? <Thumb video={v} /> : <>
            <Player ref={player} youtubeId={v.youtubeId} startSec={v.positionSec} {...playback}
              onError={x => { stop(); setFailed(x); }} />
            <Controls player={player} full={fullscreen.full} onFull={fullscreen.toggle} />
          </>}
        </div>
        {problem && (
          <div className="notice">
            <p>{PROBLEMS[problem]}</p>
            {problem === 'gone' && <button className="second" onClick={() => { setFailed(null); p.onRefresh(); }}>再確認</button>}
            {(problem === 'offline' || problem === 'other') && <button className="second" onClick={() => setFailed(null)}>もう一度読み込む</button>}
            {onYouTube}
          </div>
        )}
        <Title video={v} onRename={customName => { p.onSaved({ customName }); p.onPatch({ customName }); }} />
        <p className="meta">
          {v.customName && v.meta && <span>元の題名: {v.meta.title}</span>}
          {v.meta && <span>{v.meta.channelTitle}</span>}
          {!problem && onYouTube}
        </p>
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
      </div>
      <div>
        <div className="tabs">
          <div role="tablist" aria-label="書く場所">
            <button role="tab" aria-selected={p.tab === 'note'} onClick={() => p.onTab('note')}>学びノート</button>
            <button role="tab" aria-selected={p.tab === 'memo'} onClick={() => p.onTab('memo')}>時刻メモ{v.memoCount > 0 && ` ${v.memoCount}件`}</button>
          </div>
          <button className="second" onClick={() => p.onWide(!p.wide)}>{p.wide ? '一覧に戻る' : '広げて書く'}</button>
        </div>
        {/* 書きかけを残すため、隠すだけにする */}
        <div hidden={p.tab !== 'note'}>
          <NoteEditor videoId={v.id} hasNote={v.hasNote} leaving={p.leaving} getTime={getTime} goTo={goTo} onChanged={p.onMemos}
            onShow={() => p.onTab('note')} onInk={() => player.current?.pause()} />
        </div>
        <div hidden={p.tab !== 'memo'}><MemoPanel videoId={v.id} goTo={goTo} onChanged={p.onMemos} getTime={getTime} /></div>
        <button className="quiet danger-text" onClick={p.onDelete}>この動画を削除</button>
      </div>
    </main>
  );
}
