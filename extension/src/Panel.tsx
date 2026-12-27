import { useEffect, useRef, useState } from 'react';
import type { Video } from '../../shared/types.ts';
import { ApiError, api } from '../../web/src/api.ts';
import { displayName, stopMessage } from '../../web/src/format.ts';
import { MemoPanel } from '../../web/src/memo/MemoPanel.tsx';
import type { Watching, YouTubeTab } from './youtubeTab.ts';

const POLL = 500, RETRY = 3000;
const messageOf = (e: unknown) => e instanceof ApiError && e.code === 'forbidden'
  ? 'アプリが古いまま動いています。アプリを一度終了し、起動し直してください' : (e as Error).message;

/** 見ているタブの動画を追いかける */
export function Panel({ youtube }: { youtube: YouTubeTab }) {
  const [page, setPage] = useState<Watching | null>(null);
  useEffect(() => {
    let alive = true, busy = false;
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        const next = await youtube.read();
        // 広告の間は位置が分からないので、直前の位置を使う
        if (alive) setPage(old => next && { ...next, time: next.time ?? (old?.youtubeId === next.youtubeId ? old.time : null) });
      } finally { busy = false; }
    };
    look();
    const timer = setInterval(look, POLL);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  return (
    <main className="panel">
      {page ? <OnVideo key={page.youtubeId} page={page} youtube={youtube} />
        : <p className="hint">YouTubeで動画を開くと、ここでアプリへの追加と時刻メモができます。</p>}
    </main>
  );
}

function OnVideo({ page, youtube }: { page: Watching; youtube: YouTubeTab }) {
  const [video, setVideo] = useState<Video | null>(); // 調べ終わるまでundefined
  const [offline, setOffline] = useState(false);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState('');
  const alive = useRef(true), time = useRef(page.time);
  time.current = page.time;

  async function look() {
    try {
      const found = (await api.videos()).find(v => v.youtubeId === page.youtubeId) ?? null;
      if (alive.current) { setVideo(found); setOffline(false); }
    } catch {
      if (alive.current) setOffline(true);
    }
  }
  useEffect(() => { alive.current = true; look(); return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(look, RETRY);
    return () => clearInterval(timer);
  }, [offline]);

  async function add() {
    setAdding(true); setProblem('');
    try {
      const r = await api.importUrl(`https://www.youtube.com/watch?v=${page.youtubeId}`, null, 'video');
      if (!('needsChoice' in r)) {
        if (r.stopped) setProblem(stopMessage(r.stopped));
        else if (r.unavailable) setProblem('動画の情報を読み取れませんでした。非公開か、削除された動画の可能性があります');
      }
      await look();
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <h2>{video ? displayName(video) : page.title}</h2>
      {offline && <p role="alert" className="problem">アプリに接続できません。起動すると、自動でつながります。</p>}
      {problem && <p role="alert" className="problem">{problem}</p>}
      {!offline && video === null && (
        <div className="unsaved">
          <p className="hint">まだアプリにない動画です。追加すると、時刻メモを書けます。</p>
          <button className="primary" disabled={adding} onClick={add}>{adding ? '追加しています' : 'アプリに追加'}</button>
        </div>
      )}
      {video && (
        <MemoPanel videoId={video.id} getTime={() => time.current} goTo={sec => { youtube.seek(page.youtubeId, sec); }} onChanged={() => {}} />
      )}
    </>
  );
}
