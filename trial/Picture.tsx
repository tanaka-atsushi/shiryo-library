import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import type { Picture as PictureBlock } from '../extension/src/note/ImageBlock.tsx';
import { useImageUrl } from '../extension/src/note/useImageUrl.ts';
import { InkDialog } from '../extension/src/ink/InkDialog.tsx';
import { InkLayer } from '../extension/src/ink/InkLayer.tsx';
import { formatTime } from '../extension/src/format.ts';

export type PictureAttrs = Pick<PictureBlock, 'file' | 'ratio' | 'timeSec' | 'caption' | 'ink'>;
type Options = { goTo: (sec: number) => void };

function View({ node, selected, updateAttributes, deleteNode, extension }: NodeViewProps) {
  const a = node.attrs as PictureAttrs;
  const url = useImageUrl(a.file);
  const [inking, setInking] = useState(false);
  // 日本語の変換中に入力欄を書き換えないよう、説明は手元にも持つ
  const [caption, setCaption] = useState(a.caption);
  useEffect(() => setCaption(a.caption), [a.caption]);
  return (
    <NodeViewWrapper as="figure" className={selected ? 'picked' : ''} contentEditable={false}>
      <div className="pic" data-drag-handle style={{ aspectRatio: `1 / ${a.ratio}` }}>
        <img src={url} alt={a.caption || '貼り付けた画像'} draggable={false} />
        <InkLayer strokes={a.ink} ratio={a.ratio} />
      </div>
      <div className="cap">
        {a.timeSec !== null && <button className="stamp" onClick={() => (extension.options as Options).goTo(a.timeSec!)}>{formatTime(a.timeSec)}</button>}
        <input aria-label="画像の説明" placeholder="画像の説明を書く" maxLength={5000} value={caption}
          onChange={e => { setCaption(e.target.value); updateAttributes({ caption: e.target.value }); }} />
        <button className="second" onClick={() => setInking(true)}>{a.ink.length ? '書き込みを直す' : '書き込む'}</button>
        <button className="quiet" aria-label="画像を削除" onClick={deleteNode}>削除</button>
      </div>
      {/* 編集欄の外に出し、書き込み中の操作が文章に伝わらないようにする */}
      {inking && createPortal(
        <InkDialog picture={{ id: '', kind: 'image', ...a }} onChange={ink => updateAttributes({ ink })} onClose={() => setInking(false)} />, document.body)}
    </NodeViewWrapper>
  );
}

export const Picture = Node.create<Options>({
  name: 'picture', group: 'block', atom: true, draggable: true,
  addOptions: () => ({ goTo: () => {} }),
  addAttributes: () => Object.fromEntries(Object.entries({ file: '', ratio: 1, timeSec: null, caption: '', ink: [] }).map(([name, value]) => [name, {
    default: value,
    parseHTML: (el: HTMLElement) => JSON.parse(el.getAttribute(`data-${name}`) ?? 'null') ?? value,
    renderHTML: (attrs: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(attrs[name]) }),
  }])),
  parseHTML: () => [{ tag: 'div[data-picture]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-picture': '' }, HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(View),
});
