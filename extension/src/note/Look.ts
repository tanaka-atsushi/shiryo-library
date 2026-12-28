import { Extension, Mark, type Editor } from '@tiptap/core';
import { FONTS, isLook, LOOKS, SIDES, SIZES, type LookAttrs } from '../shared/look.ts';

const NAMES = Object.keys(LOOKS) as (keyof LookAttrs)[];

/** 書体・大きさ・色。ここで選べるものだけを受け取り、ほかのページから貼った見た目は入れない */
export const Look = Mark.create({
  name: 'look',
  addAttributes: () => Object.fromEntries(NAMES.map(name => [name, {
    default: null,
    parseHTML: (el: HTMLElement) => { const v = el.getAttribute(`data-${name}`); return isLook(name, v) ? v : null; },
    renderHTML: (a: Record<string, unknown>) => a[name] ? { [`data-${name}`]: a[name] } : {},
  }])),
  parseHTML: () => [{ tag: 'span[data-look]' }],
  renderHTML({ mark, HTMLAttributes }) {
    const a = mark.attrs as LookAttrs;
    const style = [
      a.font && `font-family: ${FONTS[a.font]!.css}`, a.size && `font-size: ${SIZES[a.size]!.css}`,
      a.color && `color: ${a.color}`, a.back && `background-color: ${a.back}`,
    ].filter(Boolean).join('; ');
    return ['span', { 'data-look': '', ...HTMLAttributes, style }, 0];
  },
});

/** 選んだ文字か、これから打つ文字の見た目を変える。nullで標準に戻す */
export const setLook = (editor: Editor, patch: Partial<LookAttrs>) => editor.chain().focus().setMark('look', patch).command(({ tr }) => {
  const plain = (attrs: object) => Object.values(attrs).every(v => v === null);
  if (tr.storedMarks) tr.setStoredMarks(tr.storedMarks.filter(m => m.type.name !== 'look' || !plain(m.attrs)));
  const { from, to } = tr.selection;
  tr.doc.nodesBetween(from, to, (n, pos) => {
    const m = n.marks.find(x => x.type.name === 'look');
    if (n.isText && m && plain(m.attrs)) tr.removeMark(pos, pos + n.nodeSize, m);
  });
  return true;
}).run();

export type Side = 'center' | 'right' | null;
export const setAlign = (editor: Editor, align: Side) =>
  editor.chain().focus().updateAttributes('paragraph', { align }).updateAttributes('heading', { align }).run();

/** 文字の見た目をまとめて標準に戻す。リンク、リスト、字下げは残す */
export const clearLook = (editor: Editor) => {
  const c = editor.chain().focus();
  for (const m of ['bold', 'italic', 'underline', 'strike', 'look']) c.unsetMark(m);
  if (!editor.state.selection.empty) c.updateAttributes('paragraph', { align: null }).command(({ tr, state }) => {
    const { from, to } = tr.selection, { heading, paragraph } = state.schema.nodes;
    tr.doc.nodesBetween(from, to, (n, pos) => { if (n.type === heading) tr.setNodeMarkup(pos, paragraph, { ...n.attrs, align: null }); });
    return true;
  });
  return c.run();
};

/** 文字のそろえ方と、Gmailと同じキー操作 */
export const LookKeys = Extension.create({
  name: 'lookKeys', priority: 1000,
  addGlobalAttributes: () => [{ types: ['paragraph', 'heading'], attributes: { align: {
    default: null,
    parseHTML: el => SIDES.find(x => x === el.getAttribute('data-align')) ?? null,
    renderHTML: ({ align }) => align ? { 'data-align': align } : {},
  } } }],
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      'Mod-Shift-9': () => editor.commands.toggleBlockquote(),
      'Alt-Shift-5': () => editor.commands.toggleStrike(),
      'Mod-\\': () => clearLook(editor),
      'Mod-Shift-l': () => setAlign(editor, null), 'Mod-Shift-e': () => setAlign(editor, 'center'), 'Mod-Shift-r': () => setAlign(editor, 'right'),
    };
  },
});
