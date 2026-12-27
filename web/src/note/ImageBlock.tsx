import type { NoteBlock } from '../../../shared/types.ts';
import { formatTime } from '../format.ts';

export type Picture = Extract<NoteBlock, { kind: 'image' }>;
export const imageUrl = (file: string) => `/api/images/${file}`;

export function ImageBlock({ block: b, goTo, onChange }: { block: Picture; goTo: (sec: number) => void; onChange: (patch: Partial<Picture>) => void }) {
  return (
    <figure>
      <div className="pic" style={{ aspectRatio: `1 / ${b.ratio}` }}><img src={imageUrl(b.file)} alt={b.caption || '貼り付けた画像'} /></div>
      <div className="cap">
        {b.timeSec !== null && <button className="stamp" onClick={() => goTo(b.timeSec!)}>{formatTime(b.timeSec)}</button>}
        <input aria-label="画像の説明" placeholder="画像の説明を書く" maxLength={5000} value={b.caption} onChange={e => onChange({ caption: e.target.value })} />
      </div>
    </figure>
  );
}
