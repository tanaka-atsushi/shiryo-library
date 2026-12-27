import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { COLORS, WIDTHS } from '../../../shared/ink.ts';
import type { Stroke } from '../../../shared/types.ts';
import type { Picture } from '../note/ImageBlock.tsx';
import { useImageUrl } from '../note/useImageUrl.ts';
import { toImagePoint } from './geometry.ts';
import { InkLayer } from './InkLayer.tsx';
import { useInk } from './useInk.ts';

const TOOLS = { pen: 'ペン', marker: 'マーカー', eraser: '消しゴム' };
type Tool = keyof typeof TOOLS;
type Choice = { tool: Tool } & Record<Stroke['tool'], { color: string; width: number }>;
/** 続けて別の画像に書くとき、前に選んだ道具から始める */
let lastChoice: Choice = { tool: 'pen', pen: { color: COLORS.赤!, width: 1 }, marker: { color: COLORS.黄!, width: 1 } };

export function InkDialog({ picture: b, onChange, onClose }: { picture: Picture; onChange: (ink: Stroke[]) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const url = useImageUrl(b.file);
  const [choice, setChoice] = useState(lastChoice);
  const ink = useInk(b.ink, onChange);
  const pointer = useRef<number | null>(null);
  useEffect(() => { if (!dialog.current!.open) dialog.current!.showModal(); }, []);

  const { tool } = choice;
  const style = tool === 'eraser' ? null : choice[tool];
  const choose = (next: Choice) => { lastChoice = next; setChoice(next); };
  const restyle = (patch: Partial<Choice['pen']>) => { if (tool !== 'eraser') choose({ ...choice, [tool]: { ...choice[tool], ...patch } }); };

  const point = (e: { clientX: number; clientY: number }, canvas: Element) => toImagePoint(e.clientX, e.clientY, canvas.getBoundingClientRect(), b.ratio);
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || pointer.current !== null) return;
    e.preventDefault();
    pointer.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = point(e, e.currentTarget);
    if (tool === 'eraser') ink.eraseAt(p);
    else ink.begin({ tool, color: choice[tool].color, width: WIDTHS[tool][choice[tool].width]! }, p);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== pointer.current) return;
    // 速く動かすと、1回の知らせに途中の位置がまとまって入る
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const x of all.length ? all : [e.nativeEvent]) {
      const p = point(x, e.currentTarget);
      if (tool === 'eraser') ink.eraseAt(p); else ink.extend(p, e.shiftKey);
    }
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    ink.end();
  }
  function keys(e: KeyboardEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) ink.redo(); else ink.undo();
  }
  return (
    <dialog ref={dialog} className="ink-dialog" aria-label="画像に書き込む" onKeyDown={keys} onClose={() => { ink.end(); onClose(); }}>
      <div className="inkbar">
        <div role="group" aria-label="道具">
          {(Object.keys(TOOLS) as Tool[]).map(t => (
            <button key={t} aria-pressed={t === tool} onClick={() => choose({ ...choice, tool: t })}>{TOOLS[t]}</button>
          ))}
        </div>
        <div role="group" aria-label="色">
          {Object.entries(COLORS).map(([name, color]) => (
            <button key={color} className="swatch" aria-label={name} title={name} disabled={!style} aria-pressed={style?.color === color}
              onClick={() => restyle({ color })}><span style={{ background: color }} /></button>
          ))}
        </div>
        <div role="group" aria-label="太さ">
          {['細', '中', '太'].map((name, width) => (
            <button key={name} disabled={!style} aria-pressed={style?.width === width} onClick={() => restyle({ width })}>{name}</button>
          ))}
        </div>
        <div>
          <button className="second" disabled={!ink.canUndo} onClick={ink.undo}>元に戻す</button>
          <button className="second" disabled={!ink.canRedo} onClick={ink.redo}>やり直す</button>
          <button className="second" disabled={!ink.strokes.length} onClick={ink.clear}>すべて消す</button>
        </div>
        <button className="primary" onClick={() => dialog.current!.close()}>完了</button>
      </div>
      <div className="canvas" style={{ aspectRatio: `1 / ${b.ratio}`, width: `min(100%, ${74 / b.ratio}vh)` }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <img src={url} alt="" draggable={false} />
        <InkLayer strokes={ink.strokes} ratio={b.ratio} />
      </div>
    </dialog>
  );
}
