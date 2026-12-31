import { useEffect, useState } from 'react';
import { api, type Candidate } from '../api.ts';
import { formatTime, stoppedSummary } from '../format.ts';
import type { ImportResult, Theme } from '../shared/types.ts';
import { LoginButton } from '../Login.tsx';
import { logout } from '../youtube/account.ts';
import { LIKED, type MyPlaylist } from '../youtube/client.ts';
import { Modal } from './dialogs.tsx';

const PRIVACY: Record<string, string> = { private: '非公開', unlisted: '限定公開', public: '公開' };
const isLogin = (e: unknown) => (e as { code?: string }).code === 'login';
type Source = { id: string; title: string };
type Props = {
  themes: Theme[]; themeId: number | null;
  /** ライブラリにある動画の、YouTubeでのID */
  known: Set<string>;
  onClose: () => void; onImported: (r: ImportResult) => void; onLogin: () => void; onLogout: () => void;
};

/** 自分のYouTubeのプレイリストから、動画を選んで追加する窓 */
export function PlaylistsDialog(p: Props) {
  const [list, setList] = useState<MyPlaylist[] | null>(null); // ログインしていなければnull
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');
  const [source, setSource] = useState<Source | null>(null);
  async function load() {
    setBusy(true); setProblem('');
    try { setList(await api.myPlaylists()); } catch (e) { setList(null); if (!isLogin(e)) setProblem((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);
  const leave = async () => { await logout(); setList(null); setProblem(''); p.onLogout(); };
  if (source) return <Modal key={source.id} title={source.title} onClose={p.onClose}><Picker {...p} source={source} onBack={() => setSource(null)} /></Modal>;
  return (
    <Modal key="list" title="自分のプレイリスト" onClose={p.onClose}>
      {problem && <p role="alert" className="problem">{problem} <button className="second" onClick={load}>もう一度読み込む</button></p>}
      {busy && <p role="status">読み込んでいます…</p>}
      {!busy && !list && !problem && <>
        <p>YouTubeで使っているGoogleアカウントにログインすると、非公開のものも含めて、自分のプレイリストが出ます。求める許可は、YouTubeを見ることだけです。</p>
        <p><LoginButton className="primary" onDone={() => { load(); p.onLogin(); }} /></p>
      </>}
      {!busy && list && <>
        <p className="hint">{list.length ? `「${list[0]!.channelTitle}」のプレイリスト ${list.length}件` : 'このアカウントで作ったプレイリストはありません。別のアカウントなら、ログアウトしてから、ログインし直してください。'}</p>
        <ul className="playlists">
          {list.map(x => (
            <li key={x.id}>
              <button onClick={() => setSource(x)}>
                {x.thumbnailUrl ? <img src={x.thumbnailUrl} alt="" /> : <i />}
                <span><strong>{x.title}</strong><span className="hint">{x.count}本・{PRIVACY[x.privacy] ?? x.privacy}</span></span>
              </button>
            </li>
          ))}
          <li><button onClick={() => setSource({ id: LIKED, title: '高く評価した動画' })}><i /><strong>高く評価した動画</strong></button></li>
        </ul>
      </>}
      <div className="row end">
        {!busy && (list || problem) && <button className="second" onClick={leave}>ログアウト</button>}
        <button className="second" onClick={p.onClose}>閉じる</button>
      </div>
    </Modal>
  );
}

/** プレイリストの中の動画を並べ、選んだものを追加する */
function Picker({ source, themes, themeId, known, onBack, onClose, onImported, onLogin }: Props & { source: Source; onBack: () => void }) {
  const [videos, setVideos] = useState<Candidate[]>([]);
  const [hidden, setHidden] = useState(0); // 非公開や削除で見られない動画の数
  const [next, setNext] = useState<string>();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [into, setInto] = useState(themeId);
  const [work, setWork] = useState<'read' | 'add' | null>('read');
  const [problem, setProblem] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const [failed, setFailed] = useState(false); // 読めなかった。もう一度読めるようにする

  async function read(token?: string) {
    setWork('read'); setProblem(''); setNeedsLogin(false); setFailed(false);
    try {
      const page = await api.playlistVideos(source.id, token);
      // 同じ動画が2回入っていても、1つにする
      setVideos(old => [...old, ...page.videos.filter(v => !old.some(o => o.youtubeId === v.youtubeId))]);
      setHidden(n => n + page.hidden); setNext(page.next);
    } catch (e) {
      setProblem((e as Error).message); setNeedsLogin(isLogin(e)); setFailed(true);
    } finally { setWork(null); }
  }
  useEffect(() => { read(); }, []);
  async function add() {
    setWork('add'); setProblem(''); setNeedsLogin(false);
    try {
      const r = await api.importVideos(videos.filter(v => picked.has(v.youtubeId)).map(v => v.youtubeId), into);
      onImported(r);
      if (!r.stopped) return onClose();
      setProblem(stoppedSummary(r)); setNeedsLogin(r.stopped.reason === 'login');
    } catch (e) { setProblem((e as Error).message); }
    setWork(null);
  }
  const toggle = (id: string) => setPicked(old => { const s = new Set(old); if (!s.delete(id)) s.add(id); return s; });
  const fresh = videos.filter(v => !known.has(v.youtubeId));
  return (
    <>
      <div className="row between">
        <button className="quiet" onClick={onBack}>一覧へ戻る</button>
        {picked.size > 0 ? <button className="quiet" onClick={() => setPicked(new Set())}>選択を外す</button>
          : fresh.length > 0 && <button className="quiet" onClick={() => setPicked(new Set(fresh.map(v => v.youtubeId)))}>すべて選ぶ</button>}
      </div>
      <ul className="playlists">
        {videos.map(v => (
          <li key={v.youtubeId}>
            <label>
              <input type="checkbox" checked={picked.has(v.youtubeId)} onChange={() => toggle(v.youtubeId)} />
              {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" loading="lazy" /> : <i />}
              <span><strong>{v.title}</strong><span className="hint">{[v.channelTitle, v.durationSec && formatTime(v.durationSec), known.has(v.youtubeId) && '登録済み'].filter(Boolean).join('・')}</span></span>
            </label>
          </li>
        ))}
        {next && !failed && <li><button className="second" disabled={!!work} onClick={() => read(next)}>続きを読み込む</button></li>}
      </ul>
      {work === 'read' && <p role="status">読み込んでいます…</p>}
      {!work && !problem && !next && !videos.length && <p>追加できる動画がありません。</p>}
      {hidden > 0 && <p className="hint">ほかに、非公開や削除で見られない動画が{hidden}本あります。</p>}
      {problem && <p role="alert" className="problem">{problem} {needsLogin ? <LoginButton onDone={() => { onLogin(); if (failed) read(next); else setProblem(''); }} />
        : failed && <button className="second" onClick={() => read(next)}>もう一度読み込む</button>}</p>}
      <label>追加先
        <select value={into ?? ''} onChange={e => setInto(e.target.value ? Number(e.target.value) : null)}>
          <option value="">未整理</option>
          {themes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <div className="row end">
        <button className="second" onClick={onClose}>閉じる</button>
        <button className="primary" disabled={!picked.size || !!work} onClick={add}>{work === 'add' ? '追加しています…' : picked.size ? `${picked.size}本を追加` : '追加する動画を選ぶ'}</button>
      </div>
    </>
  );
}
