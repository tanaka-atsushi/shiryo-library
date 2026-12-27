import { useRef, useState } from 'react';
import type { Video } from '../../../shared/types.ts';
import { displayName } from '../format.ts';

/** 題名。その場で自分用の名前を付けたり直したりできる */
export function Title({ video: v, onRename }: { video: Video; onRename: (name: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = useRef(false); // 欄が消えるときのblurで、もう一度保存しない
  const open = () => { editing.current = true; setDraft(v.customName ?? ''); };
  const close = (save: boolean) => {
    if (!editing.current) return;
    editing.current = false;
    const name = draft?.trim() || null;
    setDraft(null);
    if (save && name !== v.customName) onRename(name);
  };
  if (draft !== null) return (
    <form className="title" onSubmit={e => { e.preventDefault(); close(true); }}>
      <input autoFocus aria-label="自分用の名前" maxLength={500} value={draft} placeholder={v.meta?.title ?? '自分用の名前'}
        onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={() => close(true)}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) close(false); }} />
      <p className="hint">Enterで保存、Escでやめる。空にすると元の題名に戻ります。</p>
    </form>
  );
  return (
    <div className="title">
      <h2>{displayName(v)}</h2>
      <button className="quiet" onClick={open}>{v.customName ? '自分用の名前を直す' : '自分用の名前を付ける'}</button>
    </div>
  );
}
