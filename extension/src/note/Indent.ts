import { Extension, type Editor } from '@tiptap/core';
import type { Node as Block, ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, type Transaction } from '@tiptap/pm/state';
import { MAX_INDENT } from '../shared/look.ts';

const LISTS = ['bulletList', 'orderedList'];
const isList = (n: Block) => LISTS.includes(n.type.name);
const clamp = (n: number) => Math.min(MAX_INDENT, Math.max(0, Math.trunc(n) || 0));

const shift = (tr: Transaction, pos: number, by: number) => {
  const n = tr.doc.nodeAt(pos)!, next = clamp(n.attrs.indent + by);
  if (next !== n.attrs.indent) tr.setNodeAttribute(pos, 'indent', next);
};
/** 両端を含む、いちばん内側のリストの位置。なければnull */
function listAt($from: ResolvedPos, to: number): number | null {
  for (let d = $from.sharedDepth(to); d > 0; d--) if (isList($from.node(d))) return $from.before(d);
  return null;
}

/** 字下げを1段変える。by: 1で下げ、-1で戻す */
export function indent(editor: Editor, by: 1 | -1): boolean {
  const { $from, from, to } = editor.state.selection;
  const list = listAt($from, to);
  if (list !== null) {
    const own = editor.state.doc.nodeAt(list)!.attrs.indent as number;
    const nested = $from.doc.resolve(list).parent.type.name === 'listItem';
    // 項目を1段下げる。先頭の項目は下げる先がないので、リストごと下げる。戻すときは逆の順
    if (by > 0 ? editor.commands.sinkListItem('listItem') : !own && nested && editor.commands.liftListItem('listItem')) return true;
    return editor.commands.command(({ tr }) => { shift(tr, list, by); return true; });
  }
  return editor.commands.command(({ tr }) => {
    $from.doc.nodesBetween(from, to, (n, pos) => {
      if ('indent' in n.attrs) shift(tr, pos, by);
      return !isList(n) && !n.isTextblock;
    });
    return true;
  });
}

/** Tabで字下げ、Shift+Tabで戻す。Escのすぐ後のTabだけは、いつもどおり次の欄へ移る */
export const Indent = Extension.create({
  name: 'indent', priority: 1000, // リストが持つTabの動きより先に受け取る
  addStorage: () => ({ leaving: false }),
  addGlobalAttributes: () => [{
    types: ['paragraph', 'heading', ...LISTS],
    attributes: { indent: {
      default: 0,
      parseHTML: el => clamp(Number(el.getAttribute('data-indent'))),
      renderHTML: ({ indent: n }) => n ? { 'data-indent': n, style: `--indent: ${n}` } : {},
    } },
  }],
  addKeyboardShortcuts() {
    const { editor } = this;
    const tab = (by: 1 | -1) => () => {
      const { selection: s } = editor.state;
      if (this.storage.leaving || s instanceof NodeSelection) return false;
      const listed = listAt(s.$from, s.to) !== null;
      // 文の途中では、そこに間を空ける。行の頭か、文字を選んでいるときは字下げ
      if (by > 0 && s.empty && !listed && s.$from.parentOffset > 0) return editor.commands.command(({ tr }) => { tr.insertText('\t').scrollIntoView(); return true; });
      return indent(editor, by);
    };
    return {
      Tab: tab(1), 'Shift-Tab': tab(-1),
      Backspace: () => {
        const { empty, $from, to } = editor.state.selection;
        if (!empty || $from.parentOffset || !$from.parent.attrs.indent || listAt($from, to) !== null) return false;
        return indent(editor, -1);
      },
    };
  },
  addProseMirrorPlugins() {
    const { storage } = this;
    return [new Plugin({
      props: { handleDOMEvents: { keydown: (_view, e) => { if (e.key !== 'Tab' && e.key !== 'Shift') storage.leaving = e.key === 'Escape' && !e.isComposing; return false; }, blur: () => { storage.leaving = false; return false; } } },
      // 字下げした文をリストに変えたら、字下げはリストの側へ移す。両方に付くと、戻せなくなる
      appendTransaction: (trs, _old, state) => {
        if (!trs.some(t => t.docChanged)) return null;
        const tr = state.tr;
        state.doc.descendants((n, pos, parent) => {
          if (!n.isTextblock || !n.attrs.indent || parent?.type.name !== 'listItem') return;
          const $p = state.doc.resolve(pos), d = $p.depth;
          if ($p.index(d) === 0 && $p.index(d - 1) === 0) shift(tr, $p.before(d - 1), n.attrs.indent);
          tr.setNodeAttribute(pos, 'indent', 0);
        });
        return tr.docChanged ? tr : null;
      },
    })];
  },
});
