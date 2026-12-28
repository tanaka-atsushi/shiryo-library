import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { asText, isFilled, type NoteDoc } from '../shared/noteDoc.ts';
import type { Note } from '../shared/types.ts';
import { api } from '../api.ts';
import * as read from '../store/input.ts';
import { useLibraryChange } from '../store/useLibraryChange.ts';
import { dropDraft, readDraft, saveDraft } from './draft.ts';
import { Field, inDialog, type Cursor } from './Field.tsx';
import { useAutosave } from './useAutosave.ts';

/** 保存し終えてから離れるための手続き。保存できなければfalse */
export type Leaving = RefObject<(() => Promise<boolean>) | null>;
/** 同じタブで別のページへ移る前に、書きかけを保存する。消える内容があれば、移らない理由を返す */
export async function whyStay(leaving: Leaving): Promise<string> {
  if (leaving.current && !await leaving.current()) return '学びノートを保存できていないため、移りませんでした。ノートの案内を確かめてください';
  return '';
}
type Props = {
  videoId: number; hasNote: boolean; leaving: Leaving; onChanged: () => void;
  openLink: (url: string) => void | Promise<void>;
  /** 画像を別の窓で大きく開く。なければ、この画面の中で開く。nthは、同じ画像のうちの何枚目か（0から） */
  openPicture?: (videoId: number, file: string, nth: number) => void | Promise<void>;
  /** 保存が終わるまで下書きを残す。閉じるときに引き止められない、横のパネルで使う */
  keepDraft?: boolean;
};

/** 画面に出ている、保存済みの版。書きかけがあればnull、まだ読めていなければNONE */
type Held = () => number | null;
const NONE = -1;

export function NoteEditor(props: Props) {
  const [note, setNote] = useState<Note | null>(null);
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  const load = () => api.note(props.videoId).then(n => { cursor.current = null; setNote(n); setRound(r => r + 1); setProblem(''); }, e => setProblem(e.message));
  useEffect(() => { load(); }, []);
  const held = useRef<Held>(() => NONE);
  // 作り直しても、書いていた所から続けられるようにする
  const where = useRef<() => Cursor | null>(() => null), cursor = useRef<Cursor>(null);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(later.current); }; }, []);
  const box = useRef<HTMLDivElement>(null);
  /** 作り直す間に高さが縮み、見ていた所が動くのを防ぐ */
  const holdHeight = () => {
    const { style, offsetHeight } = box.current!;
    style.minHeight = `${offsetHeight}px`;
    setTimeout(() => { style.minHeight = ''; }, 500);
  };
  /** 別の画面で変わった内容に入れ替える */
  async function follow(): Promise<void> {
    clearTimeout(later.current);
    const before = held.current();
    if (before === null || !alive.current) return;
    // 書き込みや設定の窓を開いている間は入れ替えず、閉じるのを待つ
    if (inDialog()) { later.current = setTimeout(follow, 500); return; }
    const latest = await api.note(props.videoId).catch(() => null); // 読めなければ、今の表示を残す
    if (!latest) return;
    if (held.current() !== before || inDialog()) return follow(); // 読んでいる間に書き始めた
    if (latest.rev === before) return;
    cursor.current = where.current();
    holdHeight();
    setNote(latest); setRound(r => r + 1); setProblem('');
  }
  useLibraryChange(follow);
  const reload = () => { if (props.keepDraft) dropDraft(props.videoId); load(); };
  const failed = problem && (
    <p role="alert" className="problem">{problem} <button className="second" onClick={load}>もう一度読み込む</button></p>
  );
  return <div ref={box}>{failed}{note && <Editor key={round} note={note} held={held} cursor={cursor.current} where={where} onReload={reload} {...props} />}</div>;
}

/** 残っていた下書き。閉じる間際の保存が間に合っていれば使わない */
function leftDraft({ videoId, doc }: Note) {
  const draft = readDraft(videoId);
  if (draft && JSON.stringify(draft.doc) !== JSON.stringify(doc)) return draft;
  dropDraft(videoId);
  return null;
}

function Editor({ note, held, cursor, where, onReload, ...p }: Props & {
  note: Note; held: RefObject<Held>; cursor: Cursor | null; where: RefObject<() => Cursor | null>; onReload: () => void;
}) {
  const first = note.doc;
  const [draft] = useState(() => p.keepDraft ? leftDraft(note) : null);
  const [doc, setDoc] = useState(draft?.doc ?? first);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState('');
  const latest = useRef(p);
  latest.current = p;
  const s = useRef({
    // 下書きより新しい保存があれば、保存が断られ、どちらを残すか選べる
    rev: draft?.rev ?? note.rev, saved: first, pending: 0,
  }).current;
  const uploads = useRef(Promise.resolve());
  const now = useRef(doc);
  now.current = doc;
  const keep = () => { if (p.keepDraft) saveDraft(p.videoId, { rev: s.rev + s.pending, doc: now.current }); };
  useLayoutEffect(() => { if (doc !== s.saved) keep(); }, [doc]);
  held.current = () => now.current === s.saved ? s.rev : null;

  async function save(next: NoteDoc) {
    const base = s.rev + s.pending; // 閉じる間際だけは、前の保存の答えを待たずに続きを送る
    s.pending++;
    try {
      s.rev = Math.max(s.rev, (await api.saveNote(p.videoId, base, read.doc(next))).rev);
      s.saved = next;
    } finally {
      s.pending--;
    }
    if (p.keepDraft && now.current === next) dropDraft(p.videoId);
    if (isFilled(next) !== latest.current.hasNote) latest.current.onChanged();
  }
  const { state, flush } = useAutosave({ value: doc, saved: first, save });
  const leave = async () => { await uploads.current; return flush(); };
  useEffect(() => {
    const { leaving } = p;
    leaving.current = leave;
    return () => { if (leaving.current === leave) leaving.current = null; };
  }, []);

  /** 書きかけを保存し終えてから、ほかの所を開く。保存できなければ、案内を出して留まる */
  async function go(open: () => void | Promise<void>) {
    setProblem('');
    if (!await leave()) return;
    try { await open(); } catch (e) { setProblem(`開けませんでした。${(e as Error).message}`); }
  }
  const copy = () => navigator.clipboard.writeText(asText(doc))
    .then(() => setCopied('コピーしました'), () => setCopied('コピーできませんでした。文章を選んでコピーしてください'));
  return (
    <div className="note">
      {state === 'conflict' && (
        <div role="alert" className="notice">
          <p>別のタブでこのノートが更新されました。このタブで書いた内容は、まだ保存していません。最新を読み込むと消えるので、必要なら先にコピーしてください。{copied}</p>
          <button className="second" onClick={copy}>自分の内容をコピー</button>
          <button className="second" onClick={onReload}>最新を読み込む</button>
        </div>
      )}
      {state === 'failed' && (
        <div role="alert" className="notice">
          <p>ノートを保存できませんでした。書いた内容はこの画面に残っています。</p>
          <button className="second" onClick={flush}>もう一度保存する</button>
        </div>
      )}
      <Field first={now.current} onChange={setDoc} cursor={cursor} where={where} uploads={uploads}
        openLink={url => go(() => p.openLink(url))} openLarge={p.openPicture ? (file, nth) => go(() => p.openPicture!(p.videoId, file, nth)) : null} />
      {problem && <p role="alert" className="problem">{problem}</p>}
      <p className="hint">Windows + Shift + S で画面を切り取り、Ctrl + V で貼り付け</p>
      <p className="hint" role="status">{state === 'saving' ? '保存しています…' : state === 'saved' && doc !== first ? '保存しました' : ''}</p>
    </div>
  );
}
