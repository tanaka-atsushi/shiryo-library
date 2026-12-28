import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Memo } from '../shared/types.ts';
import { api } from '../api.ts';
import { formatTime } from '../format.ts';
import { ConfirmDialog } from '../library/dialogs.tsx';
import { useLibraryChange } from '../store/useLibraryChange.ts';
import { BAD_TIME, MAX, MemoRow, onEnter, readTime, type Edit } from './MemoRow.tsx';
import { lengthOf } from './timeline.ts';
import { Timeline } from './Timeline.tsx';

type Props = {
  videoId: number; goTo: (sec: number) => void; onChanged: () => void;
  durationSec: number | null | undefined;
  /** 前回見た所。getTimeがあれば使わない */
  positionSec?: number;
  /** 今の再生時刻。分からなければnull。渡すと書く欄をいつも出し、渡さなければ線を押したときに出す */
  getTime?: () => number | null;
  /** 一覧を開いているか */
  list: boolean; onList: (open: boolean) => void;
};
const LEAVE = 250; // 目印から枠へマウスを移す間は、消さない
const inOrder = (list: Memo[]) => [...list].sort((a, b) => (a.timeSec ?? -1) - (b.timeSec ?? -1) || a.id - b.id);

/** 書きかけのまま別の動画へ移ったり、画面を閉じたりしても、続きを書けるように残す */
function keep(key: string, text: string | null) {
  try {
    if (text) localStorage.setItem(key, text); else localStorage.removeItem(key);
  } catch { /* 空きがなくても、書き続けられるようにする */ }
}
const draftOf = (videoId: number) => `memo-draft-${videoId}`;
const editOf = (memoId: number) => `memo-draft-edit-${memoId}`;
function readEdit(memoId: number): Edit | null {
  try {
    const e = JSON.parse(localStorage.getItem(editOf(memoId)) ?? 'null');
    return typeof e?.time === 'string' && typeof e.body === 'string' ? e : null;
  } catch { return null; }
}

/** 線の下に出す枠。idsがあればそのメモを、なければ新しいメモを書く欄を出す。pinnedなら、マウスが離れても消さない */
type Bubble = { ids?: number[]; x: number; pinned: boolean };

export function MemoPanel({ videoId, durationSec, positionSec = 0, getTime, goTo, onChanged, list, onList }: Props) {
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [edits, setEdits] = useState<Record<number, Edit | null>>({}); // 一覧と枠に同じメモが出ても、食い違わない
  const [now, setNow] = useState(() => getTime?.() ?? null);
  const [body, setBody] = useState(() => localStorage.getItem(draftOf(videoId)) ?? '');
  const [fixed, setFixed] = useState<string | null>(null); // nullなら再生に合わせる
  const [noTime, setNoTime] = useState(false);
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState<Memo | null>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null), track = useRef<HTMLDivElement>(null);
  const time = useRef(getTime);
  time.current = getTime;
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = () => api.memos(videoId).then(found => { setMemos(found); setProblem(''); }, e => setProblem(e.message));
  useEffect(() => { load(); }, []);
  useLibraryChange(() => { api.memos(videoId).then(setMemos, () => {}); }); // 読めなければ、今の表示を残す
  useEffect(() => {
    if (!time.current) return;
    const timer = setInterval(() => { const t = time.current?.() ?? null; setNow(t === null ? null : Math.floor(t)); }, 500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!bubble) return;
    const away = (e: PointerEvent) => { if (!track.current?.contains(e.target as Node)) setBubble(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [!bubble]);
  useEffect(() => () => clearTimeout(leaving.current), []);

  const length = lengthOf(durationSec, [positionSec, now ?? 0, ...(memos ?? []).map(m => m.timeSec ?? 0)]);
  const inBubble = bubble?.ids && (memos ?? []).filter(m => bubble.ids!.includes(m.id));

  const stay = () => clearTimeout(leaving.current);
  const leave = () => { stay(); leaving.current = setTimeout(() => setBubble(b => b?.pinned ? b : null), LEAVE); };
  const hover = (ids: number[], x: number) => { stay(); setBubble(b => b?.pinned ? b : { ids, x, pinned: false }); };
  const press = (ids: number[], x: number) => {
    stay(); setBubble(b => b?.pinned && b.ids?.[0] === ids[0] ? null : { ids, x, pinned: true });
  };
  const pin = () => { stay(); setBubble(b => b && !b.pinned ? { ...b, pinned: true } : b); };
  /** その時刻のメモを書き始める */
  const startAt = (sec: number, x: number) => {
    stay(); setFixed(formatTime(sec)); setNoTime(false); setProblem('');
    if (getTime) { setBubble(null); input.current?.focus(); } else setBubble({ x, pinned: true });
  };
  const start = () => {
    if (fixed === null && !body && positionSec) setFixed(formatTime(positionSec));
    setProblem(''); setBubble({ x: 0, pinned: true });
  };

  const write = (text: string) => { setBody(text); keep(draftOf(videoId), text); };
  const editing = (id: number) => id in edits ? edits[id]! : readEdit(id);
  const edit = (id: number, next: Edit | null) => { setEdits(old => ({ ...old, [id]: next })); keep(editOf(id), next && JSON.stringify(next)); };
  async function add() {
    if (!body.trim() || busy.current) return;
    const playing = getTime?.() ?? null;
    const timeSec = noTime ? null : fixed !== null ? readTime(fixed) : playing === null ? null : Math.floor(playing);
    if (timeSec === undefined) { setProblem(BAD_TIME); return; }
    busy.current = true;
    try {
      const memo = await api.addMemo(videoId, { timeSec, body: body.trim() });
      setMemos(old => inOrder([...old ?? [], memo]));
      write(''); setFixed(null); setProblem('');
      if (getTime) input.current?.focus(); else { setNoTime(false); setBubble(null); }
      onChanged();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      busy.current = false;
    }
  }
  async function remove(m: Memo) {
    try {
      await api.deleteMemo(m.id);
      keep(editOf(m.id), null);
      setMemos(old => old && old.filter(x => x.id !== m.id));
      onChanged();
    } catch (e) { setProblem((e as Error).message); }
  }
  const reached = now === null ? undefined : memos?.findLast(m => m.timeSec !== null && m.timeSec <= now)?.id;

  const row = (m: Memo) => (
    <MemoRow key={m.id} memo={m} edit={editing(m.id)} onEdit={next => edit(m.id, next)} reached={m.id === reached} goTo={goTo}
      onDelete={() => setDeleting(m)}
      onSaved={next => { setMemos(old => old && inOrder(old.map(x => x.id === next.id ? next : x))); onChanged(); }} />
  );
  const trouble = problem && (
    <p role="alert" className="problem">{problem}
      {!memos && <button className="second" onClick={load}>もう一度読み込む</button>}</p>
  );
  const writing = !!bubble && !bubble.ids;
  const compose = (
    <form className="compose" onSubmit={e => { e.preventDefault(); add(); }}>
      <div className="row">
        <input className="time" aria-label="メモの時刻" placeholder="3:12" disabled={noTime}
          value={noTime ? '' : fixed ?? (now === null ? '' : formatTime(now))} onChange={e => setFixed(e.target.value)} />
        {fixed !== null && now !== null && !noTime && (
          <button type="button" className="quiet" onClick={() => setFixed(null)}>再生に合わせる</button>
        )}
        <label className="check"><input type="checkbox" checked={noTime} onChange={e => setNoTime(e.target.checked)} />時刻を付けない</label>
      </div>
      <div className="row">
        <textarea ref={input} autoFocus={!getTime} aria-label="メモ" rows={1} maxLength={MAX} value={body} placeholder="メモを書いてEnterで追加"
          onChange={e => write(e.target.value)} onKeyDown={onEnter(add)} />
        <button className="primary">{getTime ? 'メモを追加' : '追加'}</button>
      </div>
    </form>
  );

  return (
    <section className="memo" aria-label="時刻メモ">
      {getTime && compose}
      {!writing && trouble}
      <div className="track" ref={track}
        onKeyDown={e => { if (e.key === 'Escape' && bubble && !e.nativeEvent.isComposing) { e.stopPropagation(); setBubble(null); } }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !bubble?.pinned) setBubble(null); }}>
        <Timeline memos={memos ?? []} length={length} position={getTime ? now : positionSec} shown={bubble?.ids ?? []} isDraft={id => !!editing(id)}
          onHover={hover} onLeave={leave} onPress={press} onWrite={startAt} />
        {(writing || !!inBubble?.length) && (
          <div className="bubble" style={{ '--x': `${bubble!.x}px` } as CSSProperties}
            onMouseEnter={stay} onMouseLeave={leave} onPointerDown={pin} onFocus={pin}>
            {writing ? <>{compose}{trouble}</> : <ul>{inBubble!.map(row)}</ul>}
          </div>
        )}
      </div>
      <div className="foot">
        <span>{formatTime(0)}</span>
        {!getTime && <button className="second" onClick={start}>{body ? 'メモの続きを書く' : 'メモを追加'}</button>}
        {!!memos?.length && <button className="second" aria-expanded={list} onClick={() => onList(!list)}>一覧 {memos.length}件</button>}
        {memos?.length === 0 && <span className="hint">線を押すと、その時刻にメモを書けます</span>}
        <span className="end">{durationSec ? formatTime(durationSec) : ''}</span>
      </div>
      {list && !!memos?.length && <ul className="memos">{memos.map(row)}</ul>}
      {deleting && (
        <ConfirmDialog title="メモを削除" message="このメモを削除します。元に戻せません。" onClose={() => setDeleting(null)} onOk={() => remove(deleting)} />
      )}
    </section>
  );
}
