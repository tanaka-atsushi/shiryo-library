import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Extension, type Editor, type JSONContent } from '@tiptap/core';
import { Placeholder, Selection as KeepSelection } from '@tiptap/extensions';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { api } from '../extension/src/api.ts';
import { picture } from '../extension/src/note/picture.ts';
import { Indent, indent } from './Indent.ts';
import { Picture, type PictureAttrs } from './Picture.tsx';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX = 10 * 1024 * 1024;
const isWeb = (url: string) => /^https?:\/\//i.test(url);

/** 入力されたリンク先を整える。開けない形ならnull */
export function toLink(text: string): string | null {
  const t = text.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(t) && !/^[^/]+:\d/.test(t) ? t : `https://${t}`);
  return url && isWeb(url.href) && !/\s/.test(t) && (url.hostname.includes('.') || url.hostname === 'localhost') ? url.href : null;
}

/** 画像を入れ、続きを書けるよう、カーソルを画像の後ろへ移す */
function insertPicture(editor: Editor, attrs: PictureAttrs, at: number | null) {
  const node = { type: 'picture', attrs };
  (at === null ? editor.chain().insertContent(node) : editor.chain().insertContentAt(at, node)).command(({ tr }) => {
    let after = -1;
    tr.doc.descendants((n, pos) => { if (n.type.name === 'picture' && n.attrs.file === attrs.file) after = pos + n.nodeSize; });
    if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, editor.schema.nodes.paragraph!.create());
    tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
    return true;
  }).focus().run();
}

const icon = (d: string) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  bullet: icon('M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01'),
  number: icon('M9 5h8M9 10h8M9 15h8M3 3.5l1.3-.7v4.4M2.8 12.6c.4-1 2.4-1 2.4.3 0 1-2.3 1.7-2.4 3.1h2.6'),
  less: icon('M3 4h14M10 8h7M10 12h7M3 16h14M6.5 7.5L3.5 10l3 2.5'),
  more: icon('M3 4h14M10 8h7M10 12h7M3 16h14M3.5 7.5l3 2.5-3 2.5'),
  link: icon('M8.5 11.5a3.2 3.2 0 0 0 4.6 0l2.8-2.8a3.2 3.2 0 0 0-4.6-4.6l-1 1M11.5 8.5a3.2 3.2 0 0 0-4.6 0l-2.8 2.8a3.2 3.2 0 0 0 4.6 4.6l1-1'),
  image: icon('M3 4h14v12H3zM3 13.5l4-4 3.5 3.5 2.5-2.5 4 4M13 7.5h.01'),
  undo: icon('M7 4L3.5 7.5 7 11M4 7.5h7.5a4 4 0 0 1 0 8H8'),
  redo: icon('M13 4l3.5 3.5L13 11M16 7.5H8.5a4 4 0 0 0 0 8H12'),
};

function Tool({ label, keys, on, wide, disabled, run, children }: {
  label: string; keys?: string; on?: boolean; wide?: boolean; disabled?: boolean; run: () => void; children: ReactNode;
}) {
  return (
    <button type="button" className={wide ? 'wide' : ''} aria-label={label} title={keys ? `${label}（${keys}）` : label} aria-pressed={on} disabled={disabled}
      onMouseDown={e => e.preventDefault() /* 選んだ文字を保つ */} onClick={run}>{children}</button>
  );
}

function LinkForm({ editor, href, onClose }: { editor: Editor; href: string; onClose: () => void }) {
  const [asksText] = useState(!href && editor.state.selection.empty);
  const [text, setText] = useState('');
  const [url, setUrl] = useState(href);
  const [bad, setBad] = useState(false);
  const close = () => { editor.view.focus(); onClose(); };
  function submit(e: FormEvent) {
    e.preventDefault();
    const to = toLink(url);
    if (!to) return setBad(true);
    const chain = editor.chain().focus();
    if (asksText) chain.insertContent({ type: 'text', text: text.trim() || url.trim(), marks: [{ type: 'link', attrs: { href: to } }] });
    else chain.extendMarkRange('link').setLink({ href: to }).command(({ tr }) => { tr.setSelection(TextSelection.near(tr.selection.$to, -1)); return true; });
    // 続けて書く文字までリンクにならないようにする
    chain.command(({ tr, state }) => { tr.removeStoredMark(state.schema.marks.link!); return true; }).run();
    editor.view.focus(); // 次に打つ文字を落とさないよう、すぐに戻る
    onClose();
  }
  return (
    <form className="linkbar" onSubmit={submit} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
      {asksText && <input aria-label="表示する文字" placeholder="表示する文字（なくてもよい）" autoFocus value={text} onChange={e => setText(e.target.value)} />}
      <input aria-label="リンク先" placeholder="https://" autoFocus={!asksText} value={url} aria-invalid={bad} onChange={e => { setUrl(e.target.value); setBad(false); }} />
      <button className="second">{href ? '変更する' : 'リンクを付ける'}</button>
      <button type="button" className="quiet" onClick={close}>やめる</button>
      {bad && <p role="alert" className="problem">リンク先を確かめてください。例: https://example.com</p>}
    </form>
  );
}

function Tools({ editor, linking, setLinking, openLink, pick }: {
  editor: Editor; linking: boolean; setLinking: (on: boolean) => void; openLink: (url: string) => void; pick: () => void;
}) {
  const s = useEditorState({
    editor, selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), heading: e.isActive('heading'),
      bullet: e.isActive('bulletList'), number: e.isActive('orderedList'), href: e.isActive('link') ? String(e.getAttributes('link').href) : '',
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const go = () => editor.chain().focus();
  // 外した後に文字が選ばれたままだと、次に打った文字で消えるので、カーソルを元の位置へ戻す
  const unlink = () => { const { from, to } = editor.state.selection; go().extendMarkRange('link').unsetLink().setTextSelection({ from, to }).run(); };
  return (
    <div className="toolbox">
      {linking ? <LinkForm editor={editor} href={s.href} onClose={() => setLinking(false)} /> : s.href && (
        <div className="linkbar">
          <span className="href">{s.href}</span>
          <button className="second" onClick={() => openLink(s.href)}>開く</button>
          <button className="second" onClick={() => setLinking(true)}>変更</button>
          <button className="second" onClick={unlink}>外す</button>
        </div>
      )}
      <div className="tools-row" role="toolbar" aria-label="書式">
        <Tool label="太字" keys="Ctrl+B" on={s.bold} run={() => go().toggleBold().run()}><b>B</b></Tool>
        <Tool label="斜体" keys="Ctrl+I" on={s.italic} wide run={() => go().toggleItalic().run()}><i>I</i></Tool>
        <Tool label="下線" keys="Ctrl+U" on={s.underline} wide run={() => go().toggleUnderline().run()}><u>U</u></Tool>
        <Tool label="見出し" on={s.heading} run={() => go().toggleHeading({ level: 3 }).run()}><span className="word">見出し</span></Tool>
        <Tool label="箇条書き" on={s.bullet} run={() => go().toggleBulletList().run()}>{ICONS.bullet}</Tool>
        <Tool label="番号付きの一覧" on={s.number} wide run={() => go().toggleOrderedList().run()}>{ICONS.number}</Tool>
        <Tool label="字下げを戻す" keys="Shift+Tab" wide run={() => { editor.view.focus(); indent(editor, -1); }}>{ICONS.less}</Tool>
        <Tool label="字下げ" keys="Tab" wide run={() => { editor.view.focus(); indent(editor, 1); }}>{ICONS.more}</Tool>
        <Tool label="リンク" keys="Ctrl+K" on={!!s.href} run={() => setLinking(true)}>{ICONS.link}</Tool>
        <Tool label="画像を入れる" run={pick}>{ICONS.image}</Tool>
        <span className="space" />
        <Tool label="元に戻す" keys="Ctrl+Z" disabled={!s.canUndo} run={() => go().undo().run()}>{ICONS.undo}</Tool>
        <Tool label="やり直す" keys="Ctrl+Y" disabled={!s.canRedo} wide run={() => go().redo().run()}>{ICONS.redo}</Tool>
      </div>
    </div>
  );
}

export function RichEditor(p: { first: JSONContent; getTime: () => number | null; goTo: (sec: number) => void; openLink: (url: string) => void }) {
  const [linking, setLinking] = useState(false);
  const [problem, setProblem] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const latest = useRef(p);
  latest.current = p;
  const uploads = useRef(Promise.resolve());

  async function addImage(editor: Editor, file: File, timeSec: number | null, at: number | null) {
    if (!TYPES.includes(file.type)) return setProblem('PNG・JPEG・WebPの画像を選んでください');
    if (file.size > MAX) return setProblem('画像が大きすぎます。10MBまでの画像を選んでください');
    let ratio: number;
    try { ratio = await picture.ratio(file); } catch { return setProblem('画像を読み込めませんでした。別の画像を選んでください'); }
    const { file: name } = await api.uploadImage(file);
    insertPicture(editor, { file: name, ratio, timeSec, caption: '', ink: [] }, at);
  }
  function addImages(editor: Editor, files: File[], at: number | null = null) {
    const now = latest.current.getTime();
    setProblem('');
    // 2枚目からは、前の画像の後ろに移ったカーソルの位置へ入れる
    files.forEach((f, i) => { uploads.current = uploads.current.then(() => addImage(editor, f, now === null ? null : Math.floor(now), i ? null : at)); });
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] }, blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false,
        link: {
          openOnClick: false, defaultProtocol: 'https', shouldAutoLink: isWeb,
          isAllowedUri: (url, c) => c.defaultValidate(url) && isWeb(url),
        },
      }),
      Placeholder.configure({ placeholder: 'この動画で学んだことを、自分の言葉で書く' }),
      KeepSelection,
      Indent,
      Picture.configure({ goTo: sec => latest.current.goTo(sec) }),
      Extension.create({ name: 'linkKey', addKeyboardShortcuts: () => ({ 'Mod-k': () => { setLinking(true); return true; } }) }),
    ],
    content: p.first,
    editorProps: {
      attributes: { 'aria-label': '学びノート', role: 'textbox', 'aria-multiline': 'true', class: 'rich' },
      handlePaste: (_view, e) => {
        const files = [...e.clipboardData?.files ?? []];
        // 表計算などは、文字と一緒に見た目の画像も写し取る。文字を貼りたいはず
        if (!files.length || e.clipboardData!.getData('text/plain')) return false;
        addImages(editor, files);
        return true;
      },
      handleDrop: (view, e, _slice, moved) => {
        const files = [...e.dataTransfer?.files ?? []];
        if (moved || view.dragging || !files.length) return false;
        e.preventDefault();
        addImages(editor, files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? null);
        return true;
      },
      handleKeyDown: (view, e) => {
        // 画像を選んだまま文字を打っても、画像が文字に置き換わらないよう、後ろに書く
        const { selection, tr } = view.state;
        if (selection instanceof NodeSelection && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || e.key === 'Process')) {
          if (!tr.doc.resolve(selection.to).nodeAfter?.isTextblock) tr.insert(selection.to, view.state.schema.nodes.paragraph!.create());
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, selection.to + 1)));
        }
        return false;
      },
    },
  });
  return (
    <div className="editor">
      <EditorContent editor={editor} />
      {problem && <p role="alert" className="problem">{problem}</p>}
      <Tools editor={editor} linking={linking} setLinking={setLinking} openLink={p.openLink} pick={() => picker.current!.click()} />
      <input ref={picker} type="file" accept={TYPES.join()} multiple hidden aria-label="画像のファイル"
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) addImages(editor, files); }} />
    </div>
  );
}
