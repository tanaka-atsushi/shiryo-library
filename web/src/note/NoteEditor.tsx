import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { Note, NoteBlock } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { formatTime } from '../format.ts';
import { useLibraryChange } from '../store/useLibraryChange.ts';
import { dropDraft, readDraft, saveDraft } from './draft.ts';
import { ImageBlock, type Picture } from './ImageBlock.tsx';
import { picture } from './picture.ts';
import { useAutosave } from './useAutosave.ts';

const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX = 10 * 1024 * 1024;
const BAD_TYPE = 'PNG、JPEG、WebP、GIFの画像を選んでください';

/** 保存し終えてから離れるための手続き。保存できなければfalse */
export type Leaving = RefObject<(() => Promise<boolean>) | null>;
/** 同じタブで別のページへ移る前に、書きかけを保存する。消える内容があれば、移らない理由を返す */
export async function whyStay(leaving: Leaving): Promise<string> {
  if (leaving.current && !await leaving.current()) return '学びノートを保存できていないため、移りませんでした。ノートの案内を確かめてください';
  return '';
}
type Props = {
  videoId: number; hasNote: boolean; leaving: Leaving; goTo: (sec: number) => void; onChanged: () => void;
  /** 今の再生時刻。アプリ内で再生できない動画ではnull */
  getTime: () => number | null;
  /** 画像が入るので、ノートを表示してほしい */
  onShow: () => void;
  /** 画像への書き込みを始めるので、再生を止めてほしい */
  onInk: () => void;
  /** 保存が終わるまで下書きを残す。閉じるときに引き止められない、横のパネルで使う */
  keepDraft?: boolean;
};

/** 画面に出ている、保存済みの版。書きかけがあればnull、まだ読めていなければNONE */
type Held = () => number | null;
const NONE = -1;

const newText = (): NoteBlock => ({ id: crypto.randomUUID(), kind: 'text', text: '' });
/** 書く場所を必ず1つは残す */
const withText = (blocks: NoteBlock[]) => blocks.some(b => b.kind === 'text') ? blocks : [...blocks, newText()];
const isFilled = (blocks: NoteBlock[]) => blocks.some(b => b.kind === 'image' || b.text.trim());
const asText = (blocks: NoteBlock[]) => blocks.map(b => b.kind === 'text' ? b.text
  : `［画像${b.timeSec === null ? '' : ` ${formatTime(b.timeSec)}`}］${b.caption}`).filter(Boolean).join('\n\n');
const inDialog = () => !!document.querySelector('dialog[open]');
const isField = (el: EventTarget | null) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

export function NoteEditor(props: Props) {
  const [note, setNote] = useState<Note | null>(null);
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  const load = () => api.note(props.videoId).then(n => { setNote(n); setRound(r => r + 1); setProblem(''); }, e => setProblem(e.message));
  useEffect(() => { load(); }, []);
  const held = useRef<Held>(() => NONE);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(later.current); }; }, []);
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
    setNote(latest); setRound(r => r + 1); setProblem('');
  }
  useLibraryChange(follow);
  const reload = () => { if (props.keepDraft) dropDraft(props.videoId); load(); };
  const failed = problem && (
    <p role="alert" className="problem">{problem} <button className="second" onClick={load}>もう一度読み込む</button></p>
  );
  return <>{failed}{note && <Editor key={round} note={note} held={held} onReload={reload} {...props} />}</>;
}

/** 残っていた下書き。閉じる間際の保存が間に合っていれば使わない */
function leftDraft({ videoId, blocks }: Note) {
  const draft = readDraft(videoId);
  if (draft && JSON.stringify(draft.blocks) !== JSON.stringify(blocks)) return draft;
  dropDraft(videoId);
  return null;
}

function Editor({ note, held, onReload, ...p }: Props & { note: Note; held: RefObject<Held>; onReload: () => void }) {
  const [first] = useState(() => withText(note.blocks));
  const [draft] = useState(() => p.keepDraft ? leftDraft(note) : null);
  const [blocks, setBlocks] = useState(() => draft ? withText(draft.blocks) : first);
  const [removed, setRemoved] = useState<{ block: NoteBlock; index: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState('');
  const latest = useRef(p);
  latest.current = p;
  const s = useRef({
    // 下書きより新しい保存があれば、保存が断られ、どちらを残すか選べる
    rev: draft?.rev ?? note.rev, saved: first, pending: 0, at: null as string | null, uploads: Promise.resolve(),
  }).current;
  const now = useRef(blocks);
  now.current = blocks;
  const keep = () => { if (p.keepDraft) saveDraft(p.videoId, { rev: s.rev + s.pending, blocks: now.current }); };
  useLayoutEffect(() => { if (blocks !== s.saved) keep(); }, [blocks]);
  held.current = () => now.current === s.saved ? s.rev : null;
  const root = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function save(next: NoteBlock[]) {
    const base = s.rev + s.pending; // 閉じる間際だけは、前の保存の答えを待たずに続きを送る
    s.pending++;
    try {
      s.rev = Math.max(s.rev, (await api.saveNote(p.videoId, base, next)).rev);
      s.saved = next;
    } finally {
      s.pending--;
    }
    if (p.keepDraft && now.current === next) dropDraft(p.videoId);
    if (isFilled(next) !== latest.current.hasNote) latest.current.onChanged();
  }
  const { state, flush } = useAutosave({ value: blocks, saved: first, save });
  const change = (id: string, patch: { text: string } | Partial<Picture>) =>
    setBlocks(old => old.map(b => b.id === id ? { ...b, ...patch } as NoteBlock : b));

  async function addImage(file: File, timeSec: number | null) {
    if (!TYPES.includes(file.type)) return setProblem(BAD_TYPE);
    if (file.size > MAX) return setProblem('画像が大きすぎます。10MBまでの画像を選んでください');
    let ratio: number;
    try { ratio = await picture.ratio(file); } catch { return setProblem('画像を読み込めませんでした。別の画像を選んでください'); }
    try {
      const { file: name } = await api.uploadImage(file);
      const block: NoteBlock = { id: crypto.randomUUID(), kind: 'image', file: name, ratio, timeSec, caption: '', ink: [] };
      // 離れる前の保存に間に合うよう、すぐに反映する
      flushSync(() => setBlocks(old => {
        const i = old.findIndex(b => b.id === s.at);
        const n = i < 0 ? old.length : i + 1;
        return [...old.slice(0, n), block, ...(old[n]?.kind === 'text' ? [] : [newText()]), ...old.slice(n)];
      }));
      s.at = block.id;
      root.current?.querySelector<HTMLElement>(`[data-block="${block.id}"] input`)?.focus();
    } catch (e) {
      setProblem(`画像を保存できませんでした。${(e as Error).message}`);
    }
  }
  function addImages(files: File[]) {
    const now = p.getTime();
    setProblem('');
    latest.current.onShow();
    s.uploads = s.uploads.then(async () => { for (const f of files) await addImage(f, now === null ? null : Math.floor(now)); });
  }
  const add = useRef(addImages);
  add.current = addImages;

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...e.clipboardData?.files ?? []];
      if (!files.length || inDialog()) return;
      // 表計算などは、文字と一緒に見た目の画像も写し取る。入力欄では文字を貼りたいはず
      if (isField(e.target) && e.clipboardData!.getData('text/plain')) return;
      e.preventDefault();
      add.current(files);
    };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const files = [...e.dataTransfer?.files ?? []];
      if (!files.length) return;
      e.preventDefault(); // 止めないと、ブラウザがアプリの代わりにそのファイルを開く
      if (!inDialog()) add.current(files);
    };
    document.addEventListener('paste', paste);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
    };
  }, []);
  useEffect(() => {
    const { leaving } = p;
    const leave = async () => { await s.uploads; return flush(); };
    leaving.current = leave;
    return () => { if (leaving.current === leave) leaving.current = null; };
  }, []);

  const remove = (index: number) => { setRemoved({ block: blocks[index]!, index }); setBlocks(withText(blocks.filter((_, i) => i !== index))); };
  const restore = () => { setBlocks(old => old.toSpliced(removed!.index, 0, removed!.block)); setRemoved(null); };
  const copy = () => navigator.clipboard.writeText(asText(blocks))
    .then(() => setCopied('コピーしました'), () => setCopied('コピーできませんでした。文章を選んでコピーしてください'));
  const undo = removed && (
    <p className="removed" key="removed">{removed.block.kind === 'image' ? '画像' : '文章'}を削除しました <button className="second" onClick={restore}>元に戻す</button></p>
  );
  return (
    <div className="note" ref={root}>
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
      {blocks.map((b, i) => [
        removed?.index === i && undo,
        <div className="block" key={b.id} data-block={b.id} onFocus={() => { s.at = b.id; }}>
          {b.kind === 'text' ? (
            <textarea aria-label="ノートの文章" rows={1} maxLength={100_000} value={b.text} onChange={e => change(b.id, { text: e.target.value })}
              placeholder={i ? '続きを書く' : 'この動画で学んだことを、自分の言葉で書く'} />
          ) : <ImageBlock block={b} goTo={p.goTo} onInk={p.onInk} onChange={patch => change(b.id, patch)} />}
          {blocks.length > 1 && (
            <button className="quiet" aria-label={b.kind === 'image' ? '画像を削除' : '文章を削除'} onClick={() => remove(i)}>削除</button>
          )}
        </div>,
      ])}
      {removed && removed.index >= blocks.length && undo}
      {problem && <p role="alert" className="problem">{problem}</p>}
      <div className="pastebox">
        <p>Windows + Shift + S で画面を切り取り、Ctrl + V で貼り付け</p>
        <button className="second" onClick={() => picker.current!.click()}>画像を選ぶ</button>
        <input ref={picker} type="file" accept={TYPES.join()} multiple hidden aria-label="画像のファイル"
          onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) addImages(files); }} />
      </div>
      <p className="hint" role="status">{state === 'saving' ? '保存しています…' : state === 'saved' && blocks !== first ? '保存しました' : ''}</p>
    </div>
  );
}
