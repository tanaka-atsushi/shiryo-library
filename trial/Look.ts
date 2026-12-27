import { Extension, Mark, type Editor } from '@tiptap/core';

type Choice = { name: string; css: string };
export const FONTS: Record<string, Choice> = {
  mincho: { name: '明朝', css: '"BIZ UDPMincho","Yu Mincho",serif' },
  textbook: { name: '教科書体', css: '"UD Digi Kyokasho N-R","UD Digi Kyokasho NP-R","BIZ UDPMincho",serif' },
  mono: { name: '等幅', css: 'Consolas,"BIZ UDGothic",monospace' },
};
export const SIZES: Record<string, Choice> = {
  small: { name: '小', css: '.8em' }, large: { name: '大', css: '1.35em' }, huge: { name: '特大', css: '1.9em' },
};
const HUES = ['赤', 'オレンジ', '黄', '緑', '水色', '青', '紫', 'ピンク'];
const tones = (tone: string, colors: string) => colors.split(' ').map((c, i) => [`#${c}`, tone + HUES[i]] as const);
/** 文字と背景の両方で使う色。8色ずつ並べる */
export const PALETTE: Record<string, string> = Object.fromEntries([
  ...['黒', '濃い灰', '灰', '明るい灰', 'うすい灰', 'さらにうすい灰', '白に近い灰', '白'].map((n, i) => [`#${'000000 444444 666666 999999 cccccc eeeeee f3f3f3 ffffff'.split(' ')[i]}`, n] as const),
  ...tones('あざやかな', 'ff0000 ff9900 ffff00 00ff00 00ffff 0000ff 9900ff ff00ff'),
  ...tones('うすい', 'f4cccc fce5cd fff2cc d9ead3 d0e0e3 cfe2f3 d9d2e9 ead1dc'),
  ...tones('中くらいの', 'cc0000 e69138 f1c232 6aa84f 45818e 3d85c6 674ea7 a64d79'),
  ...tones('濃い', '990000 b45f06 bf9000 38761d 134f5c 0b5394 351c75 741b47'),
]);
export type LookAttrs = { font: string | null; size: string | null; color: string | null; back: string | null };
const TABLES: Record<keyof LookAttrs, Record<string, unknown>> = { font: FONTS, size: SIZES, color: PALETTE, back: PALETTE };
const NAMES = Object.keys(TABLES) as (keyof LookAttrs)[];

/** 書体・大きさ・色。ここで選べるものだけを受け取り、ほかのページから貼った見た目は入れない */
export const Look = Mark.create({
  name: 'look',
  addAttributes: () => Object.fromEntries(NAMES.map(name => [name, {
    default: null,
    parseHTML: (el: HTMLElement) => { const v = el.getAttribute(`data-${name}`); return v !== null && Object.hasOwn(TABLES[name], v) ? v : null; },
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
    parseHTML: el => ['center', 'right'].find(x => x === el.getAttribute('data-align')) ?? null,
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
