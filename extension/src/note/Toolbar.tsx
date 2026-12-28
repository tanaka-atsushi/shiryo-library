import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { FONTS, PALETTE, SIZES, type LookAttrs } from '../shared/look.ts';
import { indent } from './Indent.ts';
import { clearLook, setAlign, setLook, type Side } from './Look.ts';

const icon = (d: string) => (
  <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  bullet: icon('M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01'),
  number: icon('M9 5h8M9 10h8M9 15h8M3 3.5l1.3-.7v4.4M2.8 12.6c.4-1 2.4-1 2.4.3 0 1-2.3 1.7-2.4 3.1h2.6'),
  less: icon('M3 4h14M10 8h7M10 12h7M3 16h14M6.5 7.5L3.5 10l3 2.5'),
  more: icon('M3 4h14M10 8h7M10 12h7M3 16h14M3.5 7.5l3 2.5-3 2.5'),
  left: icon('M3 4h14M3 8h9M3 12h14M3 16h9'), center: icon('M3 4h14M5.5 8h9M3 12h14M5.5 16h9'), right: icon('M3 4h14M8 8h9M3 12h14M8 16h9'),
  quote: icon('M4 13c2.5 0 3.5-1.5 3.5-4V6H4v3.5h3.5M11.5 13c2.5 0 3.5-1.5 3.5-4V6h-3.5v3.5H15'),
  strike: icon('M3 10h14M14 6c-.4-1.500-1.900-2.500-4-2.500S6.300 4.500 6.300 6.300c0 1 .5 1.700 1.200 2.200M6 14c.4 1.500 1.900 2.500 4 2.500s3.700-1 3.700-2.800c0-.6-.1-1-.4-1.400'),
  clear: icon('M6 4h10M11 4l-1.300 4.500M8.500 12.500L7.500 16M3.500 3.500l13 13'),
  size: icon('M2.500 9.500h6M5.500 9.500V16M8 4h9.500M12.800 4v12'),
  link: icon('M8.5 11.5a3.2 3.2 0 0 0 4.6 0l2.8-2.8a3.2 3.2 0 0 0-4.6-4.6l-1 1M11.5 8.5a3.2 3.2 0 0 0-4.6 0l-2.8 2.8a3.2 3.2 0 0 0 4.6 4.6l1-1'),
  image: icon('M3 4h14v12H3zM3 13.5l4-4 3.5 3.5 2.5-2.5 4 4M13 7.5h.01'),
  undo: icon('M7 4L3.5 7.5 7 11M4 7.5h7.5a4 4 0 0 1 0 8H8'),
  redo: icon('M13 4l3.5 3.5L13 11M16 7.5H8.5a4 4 0 0 0 0 8H12'),
};

/** extra: 狭い幅では「ほかの書式」を押すまで隠す */
function Tool({ label, keys, on, extra, disabled, run, children }: {
  label: string; keys?: string; on?: boolean; extra?: boolean; disabled?: boolean; run: () => void; children: ReactNode;
}) {
  return (
    <button type="button" className={extra ? 'extra' : ''} aria-label={label} title={keys ? `${label}（${keys}）` : label} aria-pressed={on} disabled={disabled}
      onMouseDown={e => e.preventDefault() /* 選んだ文字を保つ */} onClick={run}>{children}</button>
  );
}

function Menu({ label, face, extra, children }: { label: string; face: ReactNode; extra?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState<false | 'mouse' | 'keys'>(false);
  const root = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useLayoutEffect(() => {
    if (!open) return;
    // 編集欄の右端からはみ出す分だけ、左へずらす
    const p = panel.current!, wrap = p.closest('.editor')!.getBoundingClientRect();
    p.style.maxWidth = `${wrap.width - 12}px`;
    const over = p.getBoundingClientRect().right - wrap.right + 6;
    if (over > 0) p.style.left = `${-over}px`;
    if (open === 'keys') p.querySelector('button')!.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current!.contains(e.target as Element)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  return (
    <div className={`menu ${extra ? 'extra' : ''}`} ref={root} onMouseDown={e => e.preventDefault()}>
      <button type="button" className="face" aria-label={label} title={label} aria-expanded={!!open} aria-haspopup="true" onClick={e => setOpen(o => o ? false : e.detail ? 'mouse' : 'keys')}>
        {face}<svg viewBox="0 0 8 5" width="8" height="5" aria-hidden="true"><path d="M0 0h8L4 5z" fill="currentColor" /></svg>
      </button>
      {open && <div className="panel-menu" role="group" aria-label={label} ref={panel}>{children(close)}</div>}
    </div>
  );
}

function Colors({ title, now, reset, pick }: { title: string; now: string | null; reset: string; pick: (color: string | null) => void }) {
  return (
    <div role="group" aria-label={title}>
      <p>{title}</p>
      <div className="grid">
        {Object.entries(PALETTE).map(([color, name]) => (
          <button key={color} type="button" aria-label={name} title={name} aria-pressed={color === now} style={{ background: color }} onClick={() => pick(color)} />
        ))}
      </div>
      <button type="button" className="reset" onClick={() => pick(null)}>{reset}</button>
    </div>
  );
}

export function Toolbar({ editor, onLink, pick }: { editor: Editor; onLink: () => void; pick: () => void }) {
  const [all, setAll] = useState(false);
  const s = useEditorState({
    editor, selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      heading: e.isActive('heading'), bullet: e.isActive('bulletList'), number: e.isActive('orderedList'), quote: e.isActive('blockquote'), link: e.isActive('link'),
      look: { font: null, size: null, color: null, back: null, ...e.getAttributes('look') } as LookAttrs,
      align: (e.getAttributes(e.isActive('heading') ? 'heading' : 'paragraph').align ?? null) as Side,
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const go = () => editor.chain().focus();
  const shift = (by: 1 | -1) => { editor.view.focus(); indent(editor, by); };
  const sep = <span className="sep extra" />;
  return (
    <div className={`toolbar ${all ? 'all' : ''}`} role="toolbar" aria-label="書式">
      <div className="pill">
        <Menu label="書体" extra face={<span className="font">{s.look.font ? FONTS[s.look.font]!.name : 'ゴシック'}</span>}>{close => (
          [[null, { name: 'ゴシック', css: '' }] as const, ...Object.entries(FONTS)].map(([key, f]) => (
            <button key={f.name} type="button" className="row-item" aria-pressed={s.look.font === key} style={{ fontFamily: f.css }}
              onClick={() => { setLook(editor, { font: key }); close(); }}>{f.name}</button>
          )))}</Menu>
        {sep}
        <Menu label="文字の大きさ" extra face={ICONS.size}>{close => <>
          {[['small', SIZES.small!] as const, [null, { name: '標準', css: '1em' }] as const, ['large', SIZES.large!] as const, ['huge', SIZES.huge!] as const].map(([key, z]) => (
            <button key={z.name} type="button" className="row-item" aria-pressed={s.look.size === key} onClick={() => { setLook(editor, { size: key }); close(); }}><span style={{ fontSize: z.css }}>{z.name}</span></button>
          ))}
          <button type="button" className="row-item head" aria-pressed={s.heading} onClick={() => { go().toggleHeading({ level: 3 }).run(); close(); }}>見出し</button>
        </>}</Menu>
        {sep}
        <Tool label="太字" keys="Ctrl+B" on={s.bold} run={() => go().toggleBold().run()}><b>B</b></Tool>
        <Tool label="斜体" keys="Ctrl+I" on={s.italic} extra run={() => go().toggleItalic().run()}><i>I</i></Tool>
        <Tool label="下線" keys="Ctrl+U" on={s.underline} run={() => go().toggleUnderline().run()}><u>U</u></Tool>
        <Menu label="文字の色" face={<span className="color" style={{ borderColor: s.look.color ?? 'currentColor', background: s.look.back ?? undefined }}>A</span>}>{close => (
          <div className="colors">
            <Colors title="背景の色" now={s.look.back} reset="背景の色をなくす" pick={back => { setLook(editor, { back }); close(); }} />
            <Colors title="文字の色" now={s.look.color} reset="文字の色を標準に戻す" pick={color => { setLook(editor, { color }); close(); }} />
          </div>
        )}</Menu>
        {sep}
        <Menu label="文字をそろえる" extra face={ICONS[s.align ?? 'left']}>{close => (
          <div className="sides">{([['左', null], ['中央', 'center'], ['右', 'right']] as const).map(([name, side]) => (
            <button key={name} type="button" aria-label={`${name}にそろえる`} title={`${name}にそろえる`} aria-pressed={s.align === side} onClick={() => { setAlign(editor, side); close(); }}>{ICONS[side ?? 'left']}</button>
          ))}</div>
        )}</Menu>
        <Tool label="番号付きの一覧" keys="Ctrl+Shift+7" on={s.number} extra run={() => go().toggleOrderedList().run()}>{ICONS.number}</Tool>
        <Tool label="箇条書き" keys="Ctrl+Shift+8" on={s.bullet} run={() => go().toggleBulletList().run()}>{ICONS.bullet}</Tool>
        <Tool label="字下げを戻す" keys="Shift+Tab" extra run={() => shift(-1)}>{ICONS.less}</Tool>
        <Tool label="字下げ" keys="Tab" extra run={() => shift(1)}>{ICONS.more}</Tool>
        <Tool label="引用" keys="Ctrl+Shift+9" on={s.quote} extra run={() => go().toggleBlockquote().run()}>{ICONS.quote}</Tool>
        {sep}
        <Tool label="取り消し線" keys="Alt+Shift+5" on={s.strike} extra run={() => go().toggleStrike().run()}>{ICONS.strike}</Tool>
        {sep}
        <Tool label="書式をクリア" keys="Ctrl+\" extra run={() => clearLook(editor)}>{ICONS.clear}</Tool>
        <span className="only-narrow"><Tool label="ほかの書式" on={all} run={() => setAll(!all)}>{all ? '－' : '…'}</Tool></span>
      </div>
      <div className="pill">
        <Tool label="リンク" keys="Ctrl+K" on={s.link} run={onLink}>{ICONS.link}</Tool>
        <Tool label="画像を入れる" run={pick}>{ICONS.image}</Tool>
      </div>
      <div className="pill">
        <Tool label="元に戻す" keys="Ctrl+Z" disabled={!s.canUndo} run={() => go().undo().run()}>{ICONS.undo}</Tool>
        <Tool label="やり直す" keys="Ctrl+Y" disabled={!s.canRedo} run={() => go().redo().run()}>{ICONS.redo}</Tool>
      </div>
    </div>
  );
}
