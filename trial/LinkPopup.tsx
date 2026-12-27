import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { getMarkRange, type Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';

export const isWeb = (url: string) => /^https?:\/\//i.test(url);
/** 入力されたリンク先を整える。開けない形ならnull */
export function toLink(text: string): string | null {
  const t = text.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(t) && !/^[^/]+:\d/.test(t) ? t : `https://${t}`);
  return url && isWeb(url.href) && !/\s/.test(t) && (url.hostname.includes('.') || url.hostname === 'localhost') ? url.href : null;
}

/** カーソルのあるリンクの範囲。リンクの中でなければ、選んでいる範囲 */
function rangeOf({ state }: Editor) {
  const { $from, from, to } = state.selection;
  return getMarkRange($from, state.schema.marks.link!) ?? { from, to };
}

function Form({ editor, href, onClose }: { editor: Editor; href: string; onClose: () => void }) {
  const [{ from, to, old }] = useState(() => {
    const r = rangeOf(editor), { doc } = editor.state;
    let words = doc.resolve(r.from).sameParent(doc.resolve(r.to));
    doc.nodesBetween(r.from, r.to, n => { if (n.isInline && !n.isText) words = false; });
    return { ...r, old: words ? doc.textBetween(r.from, r.to) : null }; // 段落をまたぐときは、文字は書き換えず、リンクだけを付ける
  });
  const [text, setText] = useState(old ?? '');
  const [url, setUrl] = useState(href);
  const [bad, setBad] = useState(false);
  const close = () => { editor.view.focus(); onClose(); };
  function submit(e: FormEvent) {
    e.preventDefault();
    const to_ = toLink(url);
    if (!to_) return setBad(true);
    editor.commands.command(({ tr, state }) => {
      const link = state.schema.marks.link!.create({ href: to_ });
      const marks = (from === to ? state.storedMarks ?? tr.doc.resolve(from).marks() : tr.doc.resolve(from + 1).marks()).filter(m => m.type !== link.type);
      let end = to;
      if (old !== null && (!old || (text.trim() && text !== old))) {
        const words = text.trim() || url.trim();
        tr.replaceWith(from, to, state.schema.text(words, link.addToSet(marks)));
        end = from + words.length;
      } else tr.removeMark(from, to, link.type).addMark(from, to, link);
      // 続けて書く文字までリンクにならないようにする
      tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1)).setStoredMarks(marks);
      return true;
    });
    close(); // 次に打つ文字を落とさないよう、すぐに戻る
  }
  return (
    <form onSubmit={submit} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
      {old !== null && <label>テキスト<input aria-label="表示する文字" autoFocus={!old} value={text} onChange={e => setText(e.target.value)} /></label>}
      <label>リンク<input aria-label="リンク先" placeholder="https://" autoFocus={old !== ''} value={url} aria-invalid={bad} onChange={e => { setUrl(e.target.value); setBad(false); }} /></label>
      {bad && <p role="alert" className="problem">リンク先を確かめてください。例: https://example.com</p>}
      <div><button type="button" className="quiet" onClick={close}>やめる</button><button className="second">適用</button></div>
    </form>
  );
}

/** リンクのすぐ下に出す小さな窓。カーソルがリンクに入ると出て、離れると消える */
export function LinkPopup({ editor, editing, setEditing, openLink }: {
  editor: Editor; editing: boolean; setEditing: (on: boolean) => void; openLink: (url: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({ href: e.isActive('link') ? String(e.getAttributes('link').href) : '', ...rangeOf(e), head: e.state.selection.head, size: e.state.doc.content.size }) });
  const shown = editing || !!s.href;
  function place() {
    const el = box.current;
    if (!el) return;
    const wrap = el.offsetParent!.getBoundingClientRect(), max = Math.min(s.to, editor.state.doc.content.size);
    const start = editor.view.coordsAtPos(Math.min(s.from, max)), line = editor.view.coordsAtPos(s.href ? Math.min(s.head, max) : max);
    // 折り返したリンクでは、カーソルのある行の下に出す
    const left = (start.bottom < line.top ? line.left : start.left) - wrap.left;
    el.style.left = `${Math.max(6, Math.min(left, wrap.width - el.offsetWidth - 8))}px`;
    el.style.top = `${line.bottom - wrap.top + 4}px`;
  }
  useLayoutEffect(place);
  useEffect(() => {
    if (!shown) return;
    const watch = new ResizeObserver(place); // 画像が読めたり、幅が変わったりしたとき
    watch.observe(editor.view.dom);
    return () => watch.disconnect();
  });
  if (!shown) return null;
  return (
    <div className="link-popup" ref={box}>
      {editing ? <Form editor={editor} href={s.href} onClose={() => setEditing(false)} /> : (
        <div className="link-info" onMouseDown={e => e.preventDefault()}>
          <span>リンクに移動: <button type="button" className="go" title={s.href} onClick={() => openLink(s.href)}>{s.href}</button></span>
          <button type="button" onClick={() => setEditing(true)}>変更</button>
          <button type="button" onClick={() => {
            // 外した後に文字が選ばれたままだと、次に打った文字で消えるので、カーソルは動かさない
            editor.commands.command(({ tr, state }) => { tr.removeMark(s.from, s.to, state.schema.marks.link!).removeStoredMark(state.schema.marks.link!); return true; });
            editor.view.focus();
          }}>削除</button>
        </div>
      )}
    </div>
  );
}
