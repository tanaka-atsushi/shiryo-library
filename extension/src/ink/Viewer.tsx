import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { COLORS, WIDTHS } from '../shared/ink.ts';
import type { Stroke } from '../shared/types.ts';
import { toImagePoint } from './geometry.ts';
import { InkLayer } from './InkLayer.tsx';
import { useInk } from './useInk.ts';

const TOOLS = { marker: 'マーカー', pen: 'ペン', eraser: '消しゴム', hand: '動かす' };
type Tool = keyof typeof TOOLS;
type Choice = { tool: Tool } & Record<Stroke['tool'], { color: string; width: number }>;
/** 続けて別の画像に書くとき、前に選んだ道具から始める */
let lastChoice: Choice = { tool: 'marker', pen: { color: COLORS.赤!, width: 1 }, marker: { color: COLORS.黄!, width: 1 } };
const MAX_ZOOM = 6;

/** 画像を画面いっぱいに出し、そのまま書き込めるようにする */
export function Viewer({ url, ratio, first, problem, onChange, onDelete, onClose }: {
  url: string | undefined; ratio: number; first: Stroke[]; problem?: string; onChange: (ink: Stroke[]) => void; onDelete: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), area = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState(lastChoice);
  const [zoom, setZoom] = useState(1);
  const ink = useInk(first, onChange);
  const pointer = useRef<number | null>(null);
  const grabbed = useRef({ x: 0, y: 0 });
  const [openedAt] = useState(() => performance.now());
  useEffect(() => { if (!dialog.current!.open) dialog.current!.showModal(); }, []);

  // 拡大しても、指している所（ボタンのときは真ん中）が動かないようにする
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  function zoomBy(times: number, at?: { clientX: number; clientY: number }) {
    const a = area.current!.getBoundingClientRect(), c = canvas.current!.getBoundingClientRect();
    const x = at?.clientX ?? a.left + a.width / 2, y = at?.clientY ?? a.top + a.height / 2;
    anchor.current = { x, y, fx: (x - c.left) / c.width, fy: (y - c.top) / c.height };
    setZoom(z => Math.min(MAX_ZOOM, Math.max(1, z * times)));
  }
  useLayoutEffect(() => {
    const p = anchor.current, c = canvas.current!.getBoundingClientRect();
    if (p) area.current!.scrollBy(c.left + p.fx * c.width - p.x, c.top + p.fy * c.height - p.y);
    anchor.current = null;
  }, [zoom]);
  useEffect(() => {
    const el = area.current!;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * .002), e); } };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const { tool } = choice;
  const style = tool === 'pen' || tool === 'marker' ? choice[tool] : null;
  const choose = (next: Choice) => { lastChoice = next; setChoice(next); };
  const restyle = (patch: Partial<Choice['pen']>) => choose({ ...choice, [tool]: { ...style!, ...patch } });

  const point = (e: { clientX: number; clientY: number }) => toImagePoint(e.clientX, e.clientY, canvas.current!.getBoundingClientRect(), ratio);
  function down(e: PointerEvent<HTMLDivElement>) {
    // ダブルクリックで開いたとき、2回目のクリックで点が付かないようにする
    if (e.button !== 0 || pointer.current !== null || performance.now() - openedAt < 400) return;
    e.preventDefault();
    pointer.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    grabbed.current = { x: e.clientX, y: e.clientY };
    if (tool === 'eraser') ink.eraseAt(point(e));
    else if (tool !== 'hand') ink.begin({ tool, color: choice[tool].color, width: WIDTHS[tool][choice[tool].width]! }, point(e));
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== pointer.current) return;
    if (tool === 'hand') {
      area.current!.scrollBy(grabbed.current.x - e.clientX, grabbed.current.y - e.clientY);
      grabbed.current = { x: e.clientX, y: e.clientY };
      return;
    }
    // 速く動かすと、1回の知らせに途中の位置がまとまって入る
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const x of all.length ? all : [e.nativeEvent]) if (tool === 'eraser') ink.eraseAt(point(x)); else ink.extend(point(x), e.shiftKey);
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    ink.end();
  }
  function onKey(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y')) return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) ink.redo(); else ink.undo();
  }
  // 押したボタンが使えなくなると、キーの知らせがこの画面に届かなくなるので、ページ全体で受け取る
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
  return (
    <dialog ref={dialog} className="viewer" aria-label="画像を見る・書き込む" onClose={() => { ink.end(); onClose(); }}>
      <div className="inkbar">
        <div role="group" aria-label="道具">
          {(Object.keys(TOOLS) as Tool[]).map(t => <button key={t} aria-pressed={t === tool} onClick={() => choose({ ...choice, tool: t })}>{TOOLS[t]}</button>)}
        </div>
        <div role="group" aria-label="色">
          {Object.entries(COLORS).map(([name, color]) => (
            <button key={color} className="swatch" aria-label={name} title={name} disabled={!style} aria-pressed={style?.color === color}
              onClick={() => restyle({ color })}><span style={{ background: color }} /></button>
          ))}
        </div>
        <div role="group" aria-label="太さ">
          {['細', '中', '太'].map((name, width) => <button key={name} disabled={!style} aria-pressed={style?.width === width} onClick={() => restyle({ width })}>{name}</button>)}
        </div>
        <div>
          <button className="second" disabled={!ink.canUndo} onClick={ink.undo}>元に戻す</button>
          <button className="second" disabled={!ink.canRedo} onClick={ink.redo}>やり直す</button>
        </div>
        <div role="group" aria-label="大きさ">
          <button className="second" aria-label="小さくする" disabled={zoom <= 1} onClick={() => zoomBy(1 / 1.5)}>−</button>
          <button className="second zoom" title="全体を表示する" disabled={zoom === 1} onClick={() => zoomBy(1 / zoom)}>{zoom === 1 ? '全体' : `${zoom.toFixed(1)}倍`}</button>
          <button className="second" aria-label="大きくする" disabled={zoom >= MAX_ZOOM} onClick={() => zoomBy(1.5)}>＋</button>
        </div>
        <div className="last">
          <button className="quiet" onClick={onDelete}>画像を削除</button>
          <button className="primary" autoFocus onClick={() => dialog.current!.close()}>完了</button>
        </div>
      </div>
      {problem && <p role="alert" className="problem">{problem}</p>}
      <div className="area" ref={area}>
        <div className={`canvas ${tool}`} ref={canvas} style={{ aspectRatio: `1 / ${ratio}`, width: `calc(min(100cqw, 100cqh / ${ratio}) * ${zoom})` }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <img src={url} alt="" draggable={false} />
          <InkLayer strokes={ink.strokes} ratio={ratio} />
        </div>
      </div>
    </dialog>
  );
}
