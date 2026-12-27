import { useState } from 'react';
import { createPortal } from 'react-dom';
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import type { Stroke } from '../extension/src/shared/types.ts';
import { useImageUrl } from '../extension/src/note/useImageUrl.ts';
import { InkLayer } from '../extension/src/ink/InkLayer.tsx';
import { Viewer } from './Viewer.tsx';

export type PictureAttrs = { file: string; ratio: number; ink: Stroke[] };

function View({ node, selected, updateAttributes, deleteNode, editor, getPos }: NodeViewProps) {
  const a = node.attrs as PictureAttrs;
  const url = useImageUrl(a.file);
  const [open, setOpen] = useState(false);
  // 画像を選んだままにし、閉じた後にDeleteで消したり、続きを書いたりできるようにする。
  // 閉じる知らせは遅れて届くことがあり、そこで選び直すと、もう書き始めた文章からカーソルを奪う
  const draw = (ink: Stroke[]) => { updateAttributes({ ink }); editor.commands.setNodeSelection(getPos()!); };
  return (
    <NodeViewWrapper as="figure" className={selected ? 'picked' : ''} contentEditable={false}>
      <div className="pic" data-drag-handle title="クリックで拡大・書き込み" style={{ aspectRatio: `1 / ${a.ratio}` }} onClick={() => setOpen(true)}>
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

export const Picture = Node.create({
  name: 'picture', group: 'block', atom: true, draggable: true,
  addAttributes: () => Object.fromEntries(Object.entries({ file: '', ratio: 1, ink: [] }).map(([name, value]) => [name, {
    default: value,
    parseHTML: (el: HTMLElement) => JSON.parse(el.getAttribute(`data-${name}`) ?? 'null') ?? value,
    renderHTML: (attrs: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(attrs[name]) }),
  }])),
  parseHTML: () => [{ tag: 'div[data-picture]' }],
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
