import { Fragment, useEffect, useRef, useState, type RefObject } from 'react';
import type { Video } from './shared/types.ts';
import { ApiError, api, type VideoPatch } from './api.ts';
import { displayName, stopMessage } from './format.ts';
import { MemoPanel } from './memo/MemoPanel.tsx';
import { NoteEditor, whyStay, type Leaving } from './note/NoteEditor.tsx';
import { useLibraryChange } from './store/useLibraryChange.ts';
import { useWatching } from './useWatching.ts';
import type { Watching, YouTubeTab } from './youtubeTab.ts';

const POLL = 500;
type Finish = RefObject<(() => Promise<void>) | null>;

/** 見ているタブの動画を追いかける */
type NoteLinks = { openLink: (url: string) => void; openPicture: (videoId: number, file: string, nth: number) => void };
export function Panel({ youtube, openLibraryPage, onIcon, ...links }: NoteLinks & {
  youtube: YouTubeTab; openLibraryPage: () => void;
  /** パネルを開いたままアイコンが押されたら呼ぶ。返り値で取り消す */
  onIcon: (pressed: () => void) => () => void;
}) {
  const leaving = useRef<(() => Promise<boolean>) | null>(null);
  const finish = useRef<(() => Promise<void>) | null>(null);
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

  const [stay, setStay] = useState('');
  /** パネルが閉じる前に、書きかけを守る */
  const leave = async (go: () => void) => {
    const why = await whyStay(leaving);
    setStay(why);
    if (why) return;
    await finish.current?.(); // 閉じる間際に書き始めても、書き終わらない
    go();
  };
  useEffect(() => onIcon(() => { leave(() => window.close()); }), []);
  return (
    <main className="panel">
      {page ? <OnVideo key={page.youtubeId} page={page} youtube={youtube} leaving={leaving} finish={finish} {...links} />
        : <p className="hint">YouTubeで動画を開くと、ここでライブラリへの追加、時刻メモ、学びノートができます。</p>}
      {stay && <p role="alert" className="problem stay">{stay}</p>}
      <button className="second to-library" onClick={() => leave(openLibraryPage)}>整理ページを開く</button>
    </main>
  );
}

/** 画面には何も出さず、見た様子を記録する */
function Record(p: { video: Video; page: Watching; onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; finish: Finish }) {
  useWatching(p.video, p.page, p.onSaved, p.onError, p.finish);
  return null;
}

function OnVideo({ page, youtube, leaving, finish, ...links }: NoteLinks & { page: Watching; youtube: YouTubeTab; leaving: Leaving; finish: Finish }) {
  const [video, setVideo] = useState<Video | null>(); // 調べ終わるまでundefined
  const [unread, setUnread] = useState('');
  const [adding, setAdding] = useState(false);
  const [memoList, setMemoList] = useState(false);
  const [problem, setProblem] = useState('');
  const alive = useRef(true), time = useRef(page.time);
  time.current = page.time;

  async function look() {
    try {
      const found = (await api.videos()).find(v => v.youtubeId === page.youtubeId) ?? null;
      if (alive.current) { setVideo(found); setUnread(''); }
    } catch (e) {
      if (alive.current) setUnread((e as Error).message);
    }
  }
  useEffect(() => { alive.current = true; look(); return () => { alive.current = false; }; }, []);
  useLibraryChange(look);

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
      setProblem((e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  /** 見ている間に整理ページで削除された動画は、失敗ではないので、未登録の表示に変える */
  const failed = (e: unknown) => { if (e instanceof ApiError && e.code === 'notFound') look(); else setProblem((e as Error).message); };
  const getTime = () => time.current;
  const goTo = (sec: number) => { youtube.seek(page.youtubeId, sec); };
  return (
    <>
      <h2>{video ? displayName(video) : page.title}</h2>
      {unread && <p role="alert" className="problem">{unread} <button className="second" onClick={look}>もう一度読み込む</button></p>}
      {problem && <p role="alert" className="problem">{problem}</p>}
      {!unread && video === null && (
        <div className="unsaved">
          <p className="hint">まだライブラリにない動画です。追加すると、メモとノートを書けます。</p>
          <button className="primary" disabled={adding} onClick={add}>{adding ? '追加しています' : 'ライブラリに追加'}</button>
        </div>
      )}
      {video && <Record key={`record-${video.id}`} video={video} page={page} finish={finish} onError={failed}
        onSaved={patch => setVideo(v => v && { ...v, ...patch })} />}
      {video && (
        <Fragment key={video.id}>
          <MemoPanel videoId={video.id} durationSec={video.meta?.durationSec} getTime={getTime} goTo={goTo} onChanged={() => {}}
            list={memoList} onList={setMemoList} />
          <h3>学びノート</h3>
          <NoteEditor videoId={video.id} hasNote={video.hasNote} keepDraft leaving={leaving} {...links} onChanged={look} />
        </Fragment>
      )}
    </>
  );
}
