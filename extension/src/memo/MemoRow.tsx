import { useRef, useState, type KeyboardEvent } from 'react';
import type { Memo } from '../shared/types.ts';
import { api } from '../api.ts';
import { formatTime } from '../format.ts';
import { parseTime } from './parseTime.ts';

export const BAD_TIME = '時刻は「3:12」のように入力してください。空にすると、時刻なしのメモになります';
export const MAX = 5000;

/** Enterで送る。変換を確定するEnterと、改行のShift+Enterでは送らない */
export const onEnter = (send: () => void) => (e: KeyboardEvent) => {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  send();
};
/** 時刻欄の文字を読む。読めなければundefined */
export function readTime(text: string): number | null | undefined {
  return text.trim() ? parseTime(text) ?? undefined : null;
}

export type Edit = { time: string; body: string };
type Props = {
  memo: Memo;
  /** 直している途中の中身。直していなければnull */
  edit: Edit | null; onEdit: (edit: Edit | null) => void;
  /** 再生が、このメモの所まで来ているか */
  reached?: boolean;
  goTo: (sec: number) => void; onDelete: () => void; onSaved: (m: Memo) => void;
};

/** メモ1件。一覧と、目印から出る枠で使う */
export function MemoRow({ memo: m, edit, onEdit, ...p }: Props) {
  const [problem, setProblem] = useState('');
  const busy = useRef(false);
  const pressed = useRef(false); // 書きかけが残っていただけなら、入力中のほかの欄からカーソルを奪わない
  const finish = () => { onEdit(null); setProblem(''); };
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
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); finish(); } }}>
        <div className="row">
          <input className="time" aria-label="時刻" placeholder="なし" value={edit.time} onChange={e => onEdit({ ...edit, time: e.target.value })} />
          <textarea autoFocus={pressed.current} aria-label="メモの本文" rows={1} maxLength={MAX} value={edit.body}
            onChange={e => onEdit({ ...edit, body: e.target.value })} onKeyDown={onEnter(save)} />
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
        : <button className="stamp" title="この場面を見る" onClick={() => p.goTo(m.timeSec!)}>{formatTime(m.timeSec)}</button>}
      <span className="body">{m.body}</span>
      <span className="acts">
        {m.timeSec !== null && <button className="quiet see" onClick={() => p.goTo(m.timeSec!)}>この場面を見る</button>}
        <button className="quiet" onClick={() => { pressed.current = true; onEdit({ time: m.timeSec === null ? '' : formatTime(m.timeSec), body: m.body }); }}>直す</button>
        <button className="quiet" onClick={p.onDelete}>削除</button>
      </span>
    </li>
  );
}
