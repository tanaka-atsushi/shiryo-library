import { useState } from 'react';
import type { NoteBlock } from '../../../shared/types.ts';
import { formatTime } from '../format.ts';
import { InkDialog } from '../ink/InkDialog.tsx';
import { InkLayer } from '../ink/InkLayer.tsx';
import { useImageUrl } from './useImageUrl.ts';

export type Picture = Extract<NoteBlock, { kind: 'image' }>;

export function ImageBlock({ block: b, goTo, onChange, onInk }: {
  block: Picture; goTo: (sec: number) => void; onChange: (patch: Partial<Picture>) => void; onInk: () => void;
}) {
  const url = useImageUrl(b.file);
  const [inking, setInking] = useState(false);
  return (
    <figure>
      <div className="pic" style={{ aspectRatio: `1 / ${b.ratio}` }}>
        <img src={url} alt={b.caption || '貼り付けた画像'} />
        <InkLayer strokes={b.ink} ratio={b.ratio} />
      </div>
      <div className="cap">
        {b.timeSec !== null && <button className="stamp" onClick={() => goTo(b.timeSec!)}>{formatTime(b.timeSec)}</button>}
        <input aria-label="画像の説明" placeholder="画像の説明を書く" maxLength={5000} value={b.caption} onChange={e => onChange({ caption: e.target.value })} />
        <button className="second" onClick={() => { onInk(); setInking(true); }}>{b.ink.length ? '書き込みを直す' : '書き込む'}</button>
      </div>
      {inking && <InkDialog picture={b} onChange={ink => onChange({ ink })} onClose={() => setInking(false)} />}
    </figure>
  );
}
