import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Memo } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { formatTime } from '../format.ts';
import { ConfirmDialog } from '../library/dialogs.tsx';
import { useLibraryChange } from '../store/useLibraryChange.ts';
import { parseTime } from './parseTime.ts';

type Props = {
  videoId: number; goTo: (sec: number) => void; onChanged: () => void;
  /** 今の再生時刻。アプリ内で再生できない動画ではnull */
  getTime: () => number | null;
  /** 「メモを追加」と一覧の間に置くもの */
  children?: ReactNode;
};
const BAD_TIME = '時刻は「3:12」のように入力してください。空にすると、時刻なしのメモになります';
const MAX = 5000;
const inOrder = (list: Memo[]) => [...list].sort((a, b) => (a.timeSec ?? -1) - (b.timeSec ?? -1) || a.id - b.id);

// 書きかけのまま別の動画へ移ったり、画面を閉じたりしても、続きを書けるようにする
const draftOf = (videoId: number) => `memo-draft-${videoId}`;
function keepDraft(videoId: number, text: string) {
  try {
    if (text) localStorage.setItem(draftOf(videoId), text); else localStorage.removeItem(draftOf(videoId));
  } catch { /* 空きがなくても、書き続けられるようにする */ }
}

type Edit = { time: string; body: string };
const editOf = (memoId: number) => `memo-draft-edit-${memoId}`;
function readEdit(memoId: number): Edit | null {
  try {
    const e = JSON.parse(localStorage.getItem(editOf(memoId)) ?? 'null');
    return typeof e?.time === 'string' && typeof e.body === 'string' ? e : null;
  } catch { return null; }
}

/** Enterで送る。変換を確定するEnterと、改行のShift+Enterでは送らない */
const onEnter = (send: () => void) => (e: KeyboardEvent) => {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  send();
};
/** 時刻欄の文字を読む。読めなければundefined */
function readTime(text: string): number | null | undefined {
  return text.trim() ? parseTime(text) ?? undefined : null;
}

export function MemoPanel({ videoId, getTime, goTo, onChanged, children }: Props) {
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [now, setNow] = useState(getTime);
  const [body, setBody] = useState(() => localStorage.getItem(draftOf(videoId)) ?? '');
  const [fixed, setFixed] = useState<string | null>(null); // nullなら再生に合わせる
  const [noTime, setNoTime] = useState(false);
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState<Memo | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const time = useRef(getTime);
  time.current = getTime;

  const load = () => api.memos(videoId).then(list => { setMemos(list); setProblem(''); }, e => setProblem(e.message));
  useEffect(() => { load(); }, []);
  useLibraryChange(() => { api.memos(videoId).then(setMemos, () => {}); }); // 読めなければ、今の表示を残す
  useEffect(() => {
    const timer = setInterval(() => { const t = time.current(); setNow(t === null ? null : Math.floor(t)); }, 500);
    return () => clearInterval(timer);
  }, []);

  const write = (text: string) => { setBody(text); keepDraft(videoId, text); };
  async function add() {
    if (!body.trim() || busy.current) return;
    const playing = getTime();
    const timeSec = noTime ? null : fixed !== null ? readTime(fixed) : playing === null ? null : Math.floor(playing);
    if (timeSec === undefined) { setProblem(BAD_TIME); return; }
    busy.current = true;
    try {
      const memo = await api.addMemo(videoId, { timeSec, body: body.trim() });
      setMemos(old => inOrder([...old ?? [], memo]));
      write(''); setFixed(null); setProblem('');
      input.current?.focus();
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
      localStorage.removeItem(editOf(m.id));
      setMemos(old => old && old.filter(x => x.id !== m.id));
      onChanged();
    } catch (e) { setProblem((e as Error).message); }
  }
  const reached = now === null ? undefined : memos?.findLast(m => m.timeSec !== null && m.timeSec <= now)?.id;

  return (
    <section className="memo" aria-label="時刻メモ">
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
          <textarea ref={input} aria-label="メモ" rows={1} maxLength={MAX} value={body} placeholder="メモを書いてEnterで追加"
            onChange={e => write(e.target.value)} onKeyDown={onEnter(add)} />
          <button className="primary">メモを追加</button>
        </div>
      </form>
      {problem && (
        <p role="alert" className="problem">{problem}
          {!memos && <button className="second" onClick={load}>もう一度読み込む</button>}</p>
      )}
      {children && <>{children}<h3>時刻メモ</h3></>}
      <ul className="memos">
        {memos?.map(m => (
          <MemoRow key={m.id} memo={m} reached={m.id === reached} goTo={goTo} onDelete={() => setDeleting(m)}
            onSaved={next => { setMemos(old => old && inOrder(old.map(x => x.id === next.id ? next : x))); onChanged(); }} />
        ))}
      </ul>
      {memos?.length === 0 && <p className="hint">まだメモがありません。気になった場面で書くと、時刻を押してその場面へ戻れます。</p>}
      {deleting && (
        <ConfirmDialog title="メモを削除" message="このメモを削除します。元に戻せません。" onClose={() => setDeleting(null)} onOk={() => remove(deleting)} />
      )}
    </section>
  );
}

function MemoRow({ memo: m, ...p }: {
  memo: Memo; reached: boolean; goTo: (sec: number) => void; onDelete: () => void; onSaved: (m: Memo) => void;
}) {
  const [edit, setEdit] = useState(() => readEdit(m.id));
  const change = (next: Edit) => {
    setEdit(next);
    try { localStorage.setItem(editOf(m.id), JSON.stringify(next)); } catch { /* 空きがなくても、直し続けられるようにする */ }
  };
  const finish = () => { setEdit(null); setProblem(''); localStorage.removeItem(editOf(m.id)); };
  const [problem, setProblem] = useState('');
  const busy = useRef(false);
  async function save() {
    if (!edit?.body.trim() || busy.current) return;
    const timeSec = readTime(edit.time);
    if (timeSec === undefined) { setProblem(BAD_TIME); return; }
    busy.current = true;
    try {
      p.onSaved(await api.patchMemo(m.id, { timeSec, body: edit.body.trim() }));
      finish();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      busy.current = false;
    }
  }
  if (edit) return (
    <li className="editing">
      <form onSubmit={e => { e.preventDefault(); save(); }}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) finish(); }}>
        <div className="row">
          <input className="time" aria-label="時刻" placeholder="なし" value={edit.time} onChange={e => change({ ...edit, time: e.target.value })} />
          <textarea autoFocus aria-label="メモの本文" rows={1} maxLength={MAX} value={edit.body}
            onChange={e => change({ ...edit, body: e.target.value })} onKeyDown={onEnter(save)} />
        </div>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <div className="row end">
          <button type="button" className="second" onClick={finish}>キャンセル</button>
          <button className="primary">保存</button>
        </div>
      </form>
    </li>
  );
  return (
    <li className={p.reached ? 'now' : ''}>
      {m.timeSec === null ? <span className="whole">全体</span>
        : <button className="stamp" onClick={() => p.goTo(m.timeSec!)}>{formatTime(m.timeSec)}</button>}
      <span className="body">{m.body}</span>
      <span>
        <button className="quiet" onClick={() => setEdit({ time: m.timeSec === null ? '' : formatTime(m.timeSec), body: m.body })}>直す</button>
        <button className="quiet" onClick={p.onDelete}>削除</button>
      </span>
    </li>
  );
}
