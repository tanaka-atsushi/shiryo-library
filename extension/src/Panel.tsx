import { Fragment, useEffect, useRef, useState, type RefObject } from 'react';
import type { Theme, Video } from './shared/types.ts';
import { ApiError, api, type VideoPatch } from './api.ts';
import { displayName, stopMessage, tagsOf } from './format.ts';
import { Labels } from './library/detail.tsx';
import { MemoPanel } from './memo/MemoPanel.tsx';
import { NoteEditor, whyStay, type Leaving } from './note/NoteEditor.tsx';
import { useLibraryChange } from './store/useLibraryChange.ts';
import { useCaptions } from './useCaptions.ts';
import { useWatching } from './useWatching.ts';
import type { Watching, YouTubeTab } from './youtubeTab.ts';

const POLL = 500;
type Finish = RefObject<(() => Promise<void>) | null>;

const SKIP = 'skip-sec', LONGEST = 600;
const canSkip = (sec: number) => Number.isInteger(sec) && sec >= 1 && sec <= LONGEST;
/** 少し戻る、少し進む。何秒動かすかも、ここで決めて覚える */
function Skip({ onSkip }: { onSkip: (by: number) => void }) {
  const [sec, setSec] = useState(() => { const kept = Number(localStorage.getItem(SKIP)); return canSkip(kept) ? kept : 5; });
  const [text, setText] = useState(String(sec)); // 打っている途中の、空などの使えない値も見せる
  const type = (next: string) => {
    setText(next);
    if (!canSkip(Number(next))) return;
    setSec(Number(next));
    try { localStorage.setItem(SKIP, next); } catch { /* 空きがなくても、今の秒数で動かす */ }
  };
  const button = (name: string, by: number) => (
    <button className="quiet" aria-label={`${sec}秒${name}`} title={`${sec}秒${name}`} onClick={() => onSkip(by)}
      onMouseDown={e => e.preventDefault()/* メモやノートを書いている途中で押しても、続きを書ける */}>{name}</button>
  );
  return (
    <div className="skip">
      {button('戻る', -sec)}
      <label><input type="number" aria-label="戻る秒数と進む秒数" min={1} max={LONGEST} value={text} onChange={e => type(e.target.value)} onBlur={() => setText(String(sec))} />秒</label>
      {button('進む', sec)}
    </div>
  );
}

/** 見ているタブの動画を追いかける */
type NoteLinks = { openLink: (url: string) => void; openPicture: (videoId: number, file: string, nth: number) => void };
export function Panel({ youtube, openLibraryPage, onIcon, ...links }: NoteLinks & {
  youtube: YouTubeTab; openLibraryPage: (settings?: boolean) => void;
  /** パネルを開いたままアイコンが押されたら呼ぶ。返り値で取り消す */
  onIcon: (pressed: () => void) => () => void;
}) {
  const leaving = useRef<(() => Promise<boolean>) | null>(null);
  const finish = useRef<(() => Promise<void>) | null>(null);
  const [page, setPage] = useState<Watching | null>(null);
  const busy = useRef(false);
  async function look() {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = await youtube.read();
      // 広告の間は位置もループも分からないので、直前のものを使う
      setPage(old => next && { ...next, ...next.time === null && old?.youtubeId === next.youtubeId && { time: old.time, loop: old.loop } });
    } finally { busy.current = false; }
  }
  useEffect(() => {
    look();
    const timer = setInterval(look, POLL);
    return () => clearInterval(timer);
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
    <div className="panel">
      <header>
        <button className="quiet to-library" onClick={() => leave(() => openLibraryPage())}>整理ページ</button>
        {page && <Skip onSkip={async by => { await youtube.skip(page.youtubeId, by); look(); }} />}
        {stay && <p role="alert" className="problem">{stay}</p>}
      </header>
      {page ? <OnVideo key={page.youtubeId} page={page} leaving={leaving} finish={finish} openSettings={() => leave(() => openLibraryPage(true))} {...links}
        goTo={async sec => { await youtube.seek(page.youtubeId, sec); look(); }}
        onLoop={async () => { await youtube.loop(page.youtubeId); look(); }}
        setCaptions={captions => { youtube.setCaptions(page.youtubeId, captions); }} />
        : <p className="hint">YouTubeで動画を開くと、ここでライブラリへの追加、時刻メモ、学びノートができます。</p>}
    </div>
  );
}

/** 画面には何も出さず、見た様子と字幕を記録する */
function Record(p: { video: Video; page: Watching; setCaptions: (captions: string) => void; onSaved: (patch: VideoPatch) => void; onError: (e: unknown) => void; finish: Finish }) {
  useWatching(p.video, p.page, p.onSaved, p.onError, p.finish);
  useCaptions(p.video, p.page, p.setCaptions, p.onSaved, p.onError);
  return null;
}

function OnVideo({ page, goTo, onLoop, setCaptions, leaving, finish, openSettings, ...links }: NoteLinks & {
  page: Watching; goTo: (sec: number) => void; onLoop: () => void; setCaptions: (captions: string) => void; leaving: Leaving; finish: Finish; openSettings: () => void;
}) {
  const [video, setVideo] = useState<Video | null>(); // 調べ終わるまでundefined
  const [choices, setChoices] = useState<{ themes: Theme[]; allTags: string[] }>({ themes: [], allTags: [] });
  const [unread, setUnread] = useState('');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState('');
  const [badKey, setBadKey] = useState(false);
  const alive = useRef(true);

  async function look() {
    try {
      const [all, themes] = await Promise.all([api.videos(), api.themes()]);
      if (!alive.current) return;
      setVideo(all.find(v => v.youtubeId === page.youtubeId) ?? null);
      setChoices({ themes, allTags: tagsOf(all) }); setUnread('');
    } catch (e) {
      if (alive.current) setUnread((e as Error).message);
    }
  }
  useEffect(() => { alive.current = true; look(); return () => { alive.current = false; }; }, []);
  useLibraryChange(look);

  async function add() {
    setAdding(true); setProblem(''); setBadKey(false);
    try {
      const r = await api.importUrl(`https://www.youtube.com/watch?v=${page.youtubeId}`, null, 'video');
      if (!('needsChoice' in r)) {
        if (r.stopped) { setProblem(stopMessage(r.stopped)); setBadKey(r.stopped.reason === 'key'); }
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
  /** テーマやタグを変えてから読み直す */
  const run = async (change: () => Promise<unknown>) => {
    setProblem('');
    try { await change(); await look(); } catch (e) { failed(e); }
  };
  return (
    <>
      <h2>{video ? displayName(video) : page.title}</h2>
      {unread && <p role="alert" className="problem">{unread} <button className="second" onClick={look}>もう一度読み込む</button></p>}
      {problem && <p role="alert" className="problem">{problem} {badKey && <button className="second" onClick={openSettings}>APIキーを設定する</button>}</p>}
      {!unread && video === null && (
        <div className="unsaved">
          <p className="hint">まだライブラリにない動画です。追加すると、メモとノートを書けます。</p>
          <button className="primary" disabled={adding} onClick={add}>{adding ? '追加しています' : 'ライブラリに追加'}</button>
        </div>
      )}
      {video && <Record key={`record-${video.id}`} video={video} page={page} setCaptions={setCaptions} finish={finish} onError={failed}
        onSaved={patch => setVideo(v => v && { ...v, ...patch })} />}
      {video && (
        <Fragment key={video.id}>
          <div className="props">
            <Labels video={video} {...choices} onTags={tags => run(() => api.setTags(video.id, tags))}
              onJoinTheme={id => run(() => api.bulk([video.id], { addThemeId: id }))}
              onNewTheme={name => run(async () => { const { id } = await api.createTheme(name, null); await api.bulk([video.id], { addThemeId: id }); })}
              onLeaveTheme={id => run(() => api.bulk([video.id], { removeThemeId: id }))} />
          </div>
          <MemoPanel videoId={video.id} durationSec={video.meta?.durationSec} playingSec={page.time} loop={page.loop} onLoop={onLoop} goTo={goTo} onChanged={() => {}} />
          <h3>学びノート</h3>
          <NoteEditor videoId={video.id} hasNote={video.hasNote} keepDraft leaving={leaving} {...links} onChanged={look} />
        </Fragment>
      )}
    </>
  );
}
