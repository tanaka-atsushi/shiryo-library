import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Memo } from '../shared/types.ts';
import { api } from '../api.ts';
import { formatTime } from '../format.ts';
import { ConfirmDialog } from '../library/dialogs.tsx';
import { useLibraryChange } from '../store/useLibraryChange.ts';
import { MAX, MemoRow, onEnter, type Edit } from './MemoRow.tsx';
import { lengthOf } from './timeline.ts';
import { Timeline } from './Timeline.tsx';
import type { Loop } from '../youtubeTab.ts';

type Props = {
  videoId: number; goTo: (sec: number) => void; onChanged: () => void;
  durationSec: number | null | undefined;
  /** 前回見た所。playingSecがあれば使わない */
  positionSec?: number;
  /** 今の再生時刻。分からなければnull。渡すと、メモを書く欄も出す */
  playingSec?: number | null;
  /** 覚えているループの区間。onLoopを渡すと、ループのボタンも出す */
  loop?: Loop | null; onLoop?: () => void;
};
const LOOP = {
  off: { label: 'バッファ開始', next: 'ここから、繰り返す区間を覚え始めます' },
  buffering: { label: 'バッファ中', next: 'ここまでの区間を繰り返します' },
  looping: { label: 'ループ再生中', next: '繰り返しをやめ、区間の終わりから続けます' },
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
const startOf = (videoId: number) => `memo-draft-at-${videoId}`;
const editOf = (memoId: number) => `memo-draft-edit-${memoId}`;
function readStart(videoId: number): number | null {
  const at = localStorage.getItem(startOf(videoId));
  return at === null ? null : Number(at);
}
function readEdit(memoId: number): Edit | null {
  try {
    const e = JSON.parse(localStorage.getItem(editOf(memoId)) ?? 'null');
    return typeof e?.time === 'string' && typeof e.body === 'string' ? e : null;
  } catch { return null; }
}

/** 線の下に出す、メモの枠。pinnedなら、マウスが離れても消さない */
type Bubble = { ids: number[]; x: number; pinned: boolean };

export function MemoPanel({ videoId, durationSec, positionSec = 0, playingSec, loop = null, onLoop, goTo, onChanged }: Props) {
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [edits, setEdits] = useState<Record<number, Edit | null>>({}); // 枠を閉じても、直しかけを目印で示す
  const [body, setBody] = useState(() => localStorage.getItem(draftOf(videoId)) ?? '');
  const [start, setStart] = useState(() => readStart(videoId)); // 書き始めた時刻。書く間に再生が進んでも変えない
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState<Memo | null>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const busy = useRef(false);
  const track = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = () => api.memos(videoId).then(found => { setMemos(found); setProblem(''); }, e => setProblem(e.message));
  useEffect(() => { load(); }, []);
  useLibraryChange(() => { api.memos(videoId).then(setMemos, () => {}); }); // 読めなければ、今の表示を残す
  useEffect(() => {
    if (!bubble) return;
    const away = (e: PointerEvent) => { if (!track.current?.contains(e.target as Node)) setBubble(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [!bubble]);
  useEffect(() => () => clearTimeout(leaving.current), []);

  const position = playingSec === undefined ? positionSec || null : playingSec;
  const timeSec = start ?? (position === null ? null : Math.floor(position)); // 新しいメモに付く時刻
  const length = lengthOf(durationSec, [position ?? 0, ...(memos ?? []).map(m => m.timeSec ?? 0)]);
  const stage = !loop ? 'off' : loop.to === null ? 'buffering' : 'looping';
  const inBubble = (memos ?? []).filter(m => bubble?.ids.includes(m.id));

  const stay = () => clearTimeout(leaving.current);
  const leave = () => { stay(); leaving.current = setTimeout(() => setBubble(b => b?.pinned ? b : null), LEAVE); };
  const hover = (ids: number[], x: number) => { stay(); setBubble(b => b?.pinned ? b : { ids, x, pinned: false }); };
  const press = (ids: number[], x: number) => {
    stay(); setBubble(b => b?.pinned && b.ids[0] === ids[0] ? null : { ids, x, pinned: true });
  };
  const pin = () => { stay(); setBubble(b => b && !b.pinned ? { ...b, pinned: true } : b); };

  const write = (text: string) => {
    const at = text.trim() ? timeSec : null;
    setBody(text); setStart(at);
    keep(draftOf(videoId), text); keep(startOf(videoId), at === null ? null : String(at));
  };
  const editing = (id: number) => id in edits ? edits[id]! : readEdit(id);
  const edit = (id: number, next: Edit | null) => { setEdits(old => ({ ...old, [id]: next })); keep(editOf(id), next && JSON.stringify(next)); };
  async function add() {
    if (!body.trim() || busy.current) return;
    busy.current = true;
    try {
      const memo = await api.addMemo(videoId, { timeSec, body: body.trim() });
      setMemos(old => inOrder([...old ?? [], memo]));
      write(''); setProblem('');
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

  const row = (m: Memo) => (
    <MemoRow key={m.id} memo={m} edit={editing(m.id)} onEdit={next => edit(m.id, next)} goTo={goTo}
      onDelete={() => setDeleting(m)}
      onSaved={next => { setMemos(old => old && inOrder(old.map(x => x.id === next.id ? next : x))); onChanged(); }} />
  );

  return (
    <section className="memo" aria-label="時刻メモ">
      {playingSec !== undefined && (
        <textarea className="compose" aria-label="メモ" rows={1} maxLength={MAX} value={body} placeholder="メモを書いてEnterで追加"
          onChange={e => write(e.target.value)} onKeyDown={onEnter(add)} />
      )}
      {problem && (
        <p role="alert" className="problem">{problem}
          {!memos && <button className="second" onClick={load}>もう一度読み込む</button>}</p>
      )}
      <div className="track" ref={track}
        onKeyDown={e => { if (e.key === 'Escape' && bubble && !e.nativeEvent.isComposing) { e.stopPropagation(); setBubble(null); } }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !bubble?.pinned) setBubble(null); }}>
        <Timeline memos={memos ?? []} length={length} position={position} loop={loop} shown={bubble?.ids ?? []} isDraft={id => !!editing(id)}
          onHover={hover} onLeave={leave} onPress={press}
          onSeek={sec => { stay(); setBubble(null); goTo(sec); }} />
        {bubble && inBubble.length > 0 && (
          <div className="bubble" style={{ '--x': `${bubble.x}px` } as CSSProperties}
            onMouseEnter={stay} onMouseLeave={leave} onPointerDown={pin} onFocus={pin}>
            <ul>{inBubble.map(row)}</ul>
          </div>
        )}
      </div>
      <div className="foot">
        <span>{formatTime(0)}</span>
        {onLoop && (
          <button className="loop" data-stage={stage} title={LOOP[stage].next} onClick={onLoop}
            onMouseDown={e => e.preventDefault()/* 書いている途中で押しても、続きを書ける */}>{LOOP[stage].label}</button>
        )}
        <span>{durationSec ? formatTime(durationSec) : ''}</span>
      </div>
      {deleting && (
        <ConfirmDialog title="メモを削除" message="このメモを削除します。元に戻せません。" onClose={() => setDeleting(null)} onOk={() => remove(deleting)} />
      )}
    </section>
  );
}
