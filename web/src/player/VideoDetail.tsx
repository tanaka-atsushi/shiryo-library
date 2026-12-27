import { useRef, useState } from 'react';
import type { Theme, Video, VideoStatus } from '../../../shared/types.ts';
import type { VideoPatch } from '../api.ts';
import { STATUS, displayName } from '../format.ts';
import { Thumb } from '../library/VideoList.tsx';
import { MemoPanel } from '../memo/MemoPanel.tsx';
import { Player, type PlayerHandle, type PlayerProblem } from './Player.tsx';
import { usePlayback } from './usePlayback.ts';

const PROBLEMS: Record<PlayerProblem, string> = {
  blocked: 'この動画は、投稿者の設定によりアプリ内で再生できません。',
  gone: 'この動画は、非公開になったか削除されています。自分で付けた名前、タグ、メモは残ります。',
  offline: 'プレイヤーを読み込めませんでした。ネット接続を確かめてください。',
  other: 'この動画を再生できませんでした。',
};

export function VideoDetail({ video: v, ...p }: {
  video: Video; themes: Theme[]; allTags: string[];
  onPatch: (patch: VideoPatch) => void; onTags: (tags: string[]) => void;
  onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; onMemos: () => void;
  onLeaveTheme: (id: number) => void; onRefresh: () => void; onDelete: () => void;
}) {
  const [name, setName] = useState(v.customName ?? '');
  const [tag, setTag] = useState('');
  const savedName = useRef(v.customName ?? '');
  const player = useRef<PlayerHandle>(null);
  const [failed, setFailed] = useState<PlayerProblem | null>(null);
  const problem = v.unavailable ? 'gone' : v.meta?.embeddable === false ? 'blocked' : failed;
  const { stop, ...playback } = usePlayback(v, player, p.onSaved, p.onError);
  const screen = useRef<HTMLDivElement>(null);
  /** その場面へ移る。アプリ内で再生できなければ、YouTubeをその位置で開く */
  function goTo(sec: number) {
    if (problem || !player.current) window.open(`https://www.youtube.com/watch?v=${v.youtubeId}&t=${sec}s`, '_blank', 'noopener');
    else { player.current.seek(sec); screen.current?.scrollIntoView?.({ block: 'nearest' }); }
  }
  const onYouTube = <a href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noopener">YouTubeで開く</a>;
  const saveName = () => {
    if (name.trim() === savedName.current) return; // Enterの直後にフォーカスが外れても、2回保存しない
    savedName.current = name.trim();
    p.onPatch({ customName: name.trim() || null });
  };
  return (
    <main className="detail">
      <div className="screen" ref={screen}>
        {problem ? <Thumb video={v} /> : (
          <Player ref={player} youtubeId={v.youtubeId} startSec={v.positionSec} {...playback}
            onError={x => { stop(); setFailed(x); }} />
        )}
      </div>
      {problem && (
        <div className="notice">
          <p>{PROBLEMS[problem]}</p>
          {problem === 'gone' && <button className="second" onClick={() => { setFailed(null); p.onRefresh(); }}>再確認</button>}
          {(problem === 'offline' || problem === 'other') && <button className="second" onClick={() => setFailed(null)}>もう一度読み込む</button>}
          {onYouTube}
        </div>
      )}
      <h2>{displayName(v)}</h2>
      <p className="meta">
        {v.customName && v.meta && <span>{v.meta.title}</span>}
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
      <MemoPanel videoId={v.id} goTo={goTo} onChanged={p.onMemos}
        getTime={() => problem ? null : player.current?.getTime() ?? v.positionSec} />
      <form className="field" onSubmit={e => { e.preventDefault(); saveName(); }}>
        <label>自分用の名前<input value={name} maxLength={500} placeholder="付けると、一覧でこの名前を表示します"
          onChange={e => setName(e.target.value)} onBlur={saveName} /></label>
      </form>
      <button className="quiet danger-text" onClick={p.onDelete}>この動画を削除</button>
    </main>
  );
}
