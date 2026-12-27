import { useRef, useState } from 'react';
import { Extension, type Editor, type JSONContent } from '@tiptap/core';
import { Placeholder, Selection as KeepSelection } from '@tiptap/extensions';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { api } from '../extension/src/api.ts';
import { picture } from '../extension/src/note/picture.ts';
import { Indent } from './Indent.ts';
import { isWeb, LinkPopup } from './LinkPopup.tsx';
import { Look, LookKeys } from './Look.ts';
import { Picture, type PictureAttrs } from './Picture.tsx';
import { Toolbar } from './Toolbar.tsx';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX = 10 * 1024 * 1024;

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

export function RichEditor(p: { first: JSONContent; openLink: (url: string) => void }) {
  const [linking, setLinking] = useState(false);
  const [problem, setProblem] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const uploads = useRef(Promise.resolve());

  async function addImage(editor: Editor, file: File, at: number | null) {
    if (!TYPES.includes(file.type)) return setProblem('PNG・JPEG・WebPの画像を選んでください');
    if (file.size > MAX) return setProblem('画像が大きすぎます。10MBまでの画像を選んでください');
    let ratio: number;
    try { ratio = await picture.ratio(file); } catch { return setProblem('画像を読み込めませんでした。別の画像を選んでください'); }
    const { file: name } = await api.uploadImage(file);
    insertPicture(editor, { file: name, ratio, ink: [] }, at);
  }
  function addImages(editor: Editor, files: File[], at: number | null = null) {
    setProblem('');
    // 2枚目からは、前の画像の後ろに移ったカーソルの位置へ入れる
    files.forEach((f, i) => { uploads.current = uploads.current.then(() => addImage(editor, f, i ? null : at)); });
  }

  const editor = useEditor({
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
      Picture,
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
      <LinkPopup editor={editor} editing={linking} setEditing={setLinking} openLink={p.openLink} />
      <Toolbar editor={editor} onLink={() => setLinking(true)} pick={() => picker.current!.click()} />
      <input ref={picker} type="file" accept={TYPES.join()} multiple hidden aria-label="画像のファイル"
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) addImages(editor, files); }} />
    </div>
  );
}
