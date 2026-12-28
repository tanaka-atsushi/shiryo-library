import { useState } from 'react';
import { createPortal } from 'react-dom';
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { InkLayer } from '../ink/InkLayer.tsx';
import { Viewer } from '../ink/Viewer.tsx';
import type { PictureAttrs } from '../shared/noteDoc.ts';
import type { Stroke } from '../shared/types.ts';
import { picture } from '../store/input.ts';
import { useImageUrl } from './useImageUrl.ts';

/** 画像を別の窓で大きく開く。nthは、同じ画像のうちの何枚目か（0から）。nullなら、この画面の中で開く */
export type OpenLarge = (file: string, nth: number) => void;

function View({ node, selected, updateAttributes, deleteNode, editor, getPos, extension }: NodeViewProps) {
  const a = node.attrs as PictureAttrs;
  const url = useImageUrl(a.file);
  const [open, setOpen] = useState(false);
  // 画像を選んだままにし、閉じた後にDeleteで消したり、続きを書いたりできるようにする。
  // 閉じる知らせは遅れて届くことがあり、そこで選び直すと、もう書き始めた文章からカーソルを奪う
  const draw = (ink: Stroke[]) => { updateAttributes({ ink }); editor.commands.setNodeSelection(getPos()!); };
  function enlarge() {
    const { openLarge } = extension.options as { openLarge: OpenLarge | null };
    if (!openLarge) return setOpen(true);
    let nth = 0;
    editor.state.doc.nodesBetween(0, getPos()!, n => { if (n.type === node.type && n.attrs.file === a.file) nth++; });
    openLarge(a.file, nth);
  }
  return (
    <NodeViewWrapper as="figure" className={selected ? 'picked' : ''} contentEditable={false}>
      <div className="pic" data-drag-handle title="クリックで拡大・書き込み" style={{ aspectRatio: `1 / ${a.ratio}` }} onClick={enlarge}>
        <img src={url} alt="ノートの画像" draggable={false} />
        <InkLayer strokes={a.ink} ratio={a.ratio} />
      </div>
      {/* 編集欄の外に出し、書き込み中の操作が文章に伝わらないようにする */}
      {open && createPortal(
        <Viewer url={url} ratio={a.ratio} first={a.ink} onChange={draw} onClose={() => { setOpen(false); editor.view.focus(); }}
          onDelete={() => { setOpen(false); deleteNode(); editor.view.focus(); }} />, document.body)}
    </NodeViewWrapper>
  );
}

const read = (el: HTMLElement, name: string) => JSON.parse(el.getAttribute(`data-${name}`) ?? 'null');
export const Picture = Node.create<{ openLarge: OpenLarge | null }>({
  name: 'picture', group: 'block', atom: true, draggable: true,
  addOptions: () => ({ openLarge: null }),
  addAttributes: () => Object.fromEntries(Object.entries({ file: '', ratio: 1, ink: [] }).map(([name, value]) => [name, {
    default: value, parseHTML: (el: HTMLElement) => read(el, name),
    renderHTML: (attrs: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(attrs[name]) }),
  }])),
  // ほかのページから、形の合わないものを貼られても入れない。入ると、ノートを保存できなくなる
  parseHTML: () => [{ tag: 'div[data-picture]', getAttrs: el => {
    try { picture({ file: read(el, 'file'), ratio: read(el, 'ratio'), ink: read(el, 'ink') }); return null; } catch { return false; }
  } }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-picture': '' }, HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(View),
  addKeyboardShortcuts() {
    return {
      // 矢印キーで画像を選んだときは、Enterで開く
      Enter: ({ editor }) => {
        const { selection: s } = editor.state;
        if (!(s instanceof NodeSelection) || s.node.type.name !== this.name) return false;
        (editor.view.nodeDOM(s.from) as HTMLElement).querySelector<HTMLElement>('.pic')!.click();
        return true;
      },
    };
  },
});
