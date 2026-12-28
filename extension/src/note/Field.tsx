import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Extension, type Editor } from '@tiptap/core';
import { Placeholder, Selection as KeepSelection } from '@tiptap/extensions';
import type { Node } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { api } from '../api.ts';
import { isWeb } from '../shared/look.ts';
import type { NoteDoc, PictureAttrs } from '../shared/noteDoc.ts';
import { Indent } from './Indent.ts';
import { LinkPopup } from './LinkPopup.tsx';
import { Look, LookKeys } from './Look.ts';
import { Picture, type OpenLarge } from './Picture.tsx';
import { picture } from './picture.ts';
import { Toolbar } from './Toolbar.tsx';

const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX = 10 * 1024 * 1024;
const BAD_TYPE = 'PNG、JPEG、WebP、GIFの画像を選んでください';
const isField = (el: EventTarget | null) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
export const inDialog = () => !!document.querySelector('dialog[open]');

/** カーソルや、選んでいる範囲。pictureなら画像を1枚選んでいる */
export type Cursor = { from: number; to: number; picture: boolean };
function selectionIn(doc: Node, c: Cursor) {
  const at = (n: number) => doc.resolve(Math.min(n, doc.content.size));
  return c.picture && at(c.from).nodeAfter?.type.name === 'picture' ? NodeSelection.create(doc, c.from) : TextSelection.between(at(c.from), at(c.to));
}

/** 画像を入れ、続きを書けるよう、カーソルを画像の後ろへ移す。atがnullなら、カーソルの所に入れる */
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

type Props = {
  first: NoteDoc; onChange: (doc: NoteDoc) => void;
  /** 作り直す前にカーソルがあった所。なければ、まだ書き始めていない */
  cursor: Cursor | null;
  /** 今のカーソルを読む手続きを置く。編集欄を使っていなければnullを返す */
  where: RefObject<() => Cursor | null>;
  /** 送っている途中の画像 */
  uploads: RefObject<Promise<void>>;
  /** 画像が入る */
  onImage: () => void;
  openLink: (url: string) => void;
  /** なければ、画像をこの画面の中で大きく開く */
  openLarge: OpenLarge | null;
};

/** 学びノートの編集欄 */
export function Field(props: Props) {
  const p = useRef(props);
  p.current = props;
  const [linking, setLinking] = useState(false);
  const [problem, setProblem] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const started = useRef(!!props.cursor);

  /** 入れる場所。nullなら、カーソルの所 */
  function place(editor: Editor): number | null {
    const { selection, doc } = editor.state;
    // 選んでいる画像を、新しい画像で置き換えない
    if (started.current) return selection instanceof NodeSelection ? selection.to : null;
    const last = doc.lastChild!;
    return doc.content.size - (last.type.name === 'paragraph' && !last.childCount ? last.nodeSize : 0);
  }
  async function addImage(editor: Editor, file: File, at: number | null) {
    if (!TYPES.includes(file.type)) return setProblem(BAD_TYPE);
    if (file.size > MAX) return setProblem('画像が大きすぎます。10MBまでの画像を選んでください');
    let ratio: number;
    try { ratio = await picture.ratio(file); } catch { return setProblem('画像を読み込めませんでした。別の画像を選んでください'); }
    try {
      const { file: name } = await api.uploadImage(file);
      if (editor.isDestroyed) return;
      const to = at === null ? place(editor) : Math.min(at, editor.state.doc.content.size);
      // 離れる前の保存に間に合うよう、すぐに反映する
      flushSync(() => insertPicture(editor, { file: name, ratio, ink: [] }, to));
      started.current = true;
    } catch (e) {
      setProblem(`画像を保存できませんでした。${(e as Error).message}`);
    }
  }
  function addImages(files: File[], at: number | null = null) {
    setProblem('');
    p.current.onImage();
    // 2枚目からは、前の画像の後ろに移ったカーソルの所へ入れる
    files.forEach((f, i) => { p.current.uploads.current = p.current.uploads.current.then(() => addImage(editor, f, i ? null : at)); });
  }
  const add = useRef(addImages);
  add.current = addImages;

  const [options] = useState(() => ({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] }, code: false, codeBlock: false, horizontalRule: false,
        link: {
          openOnClick: false, defaultProtocol: 'https', shouldAutoLink: isWeb,
          isAllowedUri: (url, c) => c.defaultValidate(url) && isWeb(url),
        },
      }),
      Placeholder.configure({ placeholder: 'この動画で学んだことを、自分の言葉で書く' }),
      KeepSelection,
      Indent, Look, LookKeys,
      Picture.configure({ openLarge: props.openLarge && ((file, nth) => p.current.openLarge!(file, nth)) }),
      Extension.create({ name: 'linkKey', addKeyboardShortcuts: () => ({ 'Mod-k': () => { setLinking(true); return true; } }) }),
    ],
    content: props.first,
    onUpdate: ({ editor }: { editor: Editor }) => p.current.onChange(editor.getJSON() as NoteDoc),
    onFocus: () => { started.current = true; },
    editorProps: {
      attributes: { 'aria-label': 'ノートの文章', role: 'textbox', 'aria-multiline': 'true', class: 'rich' },
      handlePaste: (_view, e) => {
        const files = [...e.clipboardData?.files ?? []];
        // 表計算などは、文字と一緒に見た目の画像も写し取る。文字を貼りたいはず
        if (!files.length || e.clipboardData!.getData('text/plain')) return false;
        add.current(files);
        return true;
      },
      handleDrop: (view, e, _slice, moved) => {
        const files = [...e.dataTransfer?.files ?? []];
        if (moved || view.dragging || !files.length) return false;
        e.preventDefault();
        add.current(files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? null);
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
  }) satisfies Parameters<typeof useEditor>[0]);
  const editor = useEditor(options);

  useEffect(() => {
    if (props.cursor) {
      editor.view.dispatch(editor.state.tr.setSelection(selectionIn(editor.state.doc, props.cursor)));
      editor.view.dom.focus({ preventScroll: true });
    }
    props.where.current = () => {
      if (editor.isDestroyed || !editor.view.hasFocus()) return null;
      const { selection: s } = editor.state;
      return { from: s.from, to: s.to, picture: s instanceof NodeSelection };
    };
  }, [editor]);
  // 編集欄の外で貼ったり置いたりした画像も受け取る。編集欄が受け取ったものは、止めた印が付いている
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...e.clipboardData?.files ?? []];
      if (e.defaultPrevented || !files.length || inDialog()) return;
      if (isField(e.target) && e.clipboardData!.getData('text/plain')) return;
      e.preventDefault();
      add.current(files);
    };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const files = [...e.dataTransfer?.files ?? []];
      if (e.defaultPrevented || !files.length) return;
      e.preventDefault(); // 止めないと、ブラウザがこの画面の代わりにそのファイルを開く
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

  return (
    <div className="editor">
      <EditorContent editor={editor} />
      {problem && <p role="alert" className="problem">{problem}</p>}
      <LinkPopup editor={editor} editing={linking} setEditing={setLinking} openLink={props.openLink} />
      <Toolbar editor={editor} onLink={() => setLinking(true)} pick={() => picker.current!.click()} />
      <input ref={picker} type="file" accept={TYPES.join()} multiple hidden aria-label="画像のファイル"
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) addImages(files); }} />
    </div>
  );
}
