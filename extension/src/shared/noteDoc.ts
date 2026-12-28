import type { Stroke } from './types.ts';

/** 学びノートの中身。編集欄（Tiptap）がそのまま読み書きする形で、既定のままの値は省く */
export type NoteDoc = { type: 'doc'; content: DocNode[] };
export type DocNode = { type: string; attrs?: Record<string, unknown>; content?: DocNode[]; text?: string; marks?: DocMark[] };
export type DocMark = { type: string; attrs?: Record<string, unknown> };
export type PictureAttrs = { file: string; ratio: number; ink: Stroke[] };

const line = (text = ''): DocNode => text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
export const emptyDoc = (): NoteDoc => ({ type: 'doc', content: [line()] });

/** 書式を付けられなかった頃のノート。前の版の保存、控え、下書きに残っている */
export type OldBlock =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'image'; file: string; ratio: number; timeSec: number | null; caption: string; ink: Stroke[] };
/** 画像の説明は、すぐ下の文章にする。画像の時刻は、今は使わない */
export function fromBlocks(blocks: OldBlock[]): NoteDoc {
  const lines = (text: string) => text ? text.split('\n').map(line) : [];
  const content = blocks.flatMap(b => b.kind === 'text' ? lines(b.text)
    : [{ type: 'picture', attrs: { file: b.file, ratio: b.ratio, ink: b.ink } }, ...lines(b.caption)]);
  // 編集欄は、画像の後ろに書く場所を必ず置く。開いただけで内容が変わらないよう、先に置く
  return { type: 'doc', content: content.at(-1)?.type === 'paragraph' ? content : [...content, line()] };
}

/** 入れ子の中まで順に見る */
function walk(nodes: DocNode[], see: (n: DocNode) => void) {
  for (const n of nodes) { see(n); if (n.content) walk(n.content, see); }
}
function picturesIn(doc: NoteDoc): PictureAttrs[] {
  const found: PictureAttrs[] = [];
  walk(doc.content, n => { if (n.type === 'picture') found.push(n.attrs as PictureAttrs); });
  return found;
}
/** 使っている画像のファイル名 */
export const filesIn = (doc: NoteDoc) => new Set(picturesIn(doc).map(p => p.file));
/** fileの画像のうち、nth枚目（0から） */
export const pictureIn = (doc: NoteDoc, file: string, nth: number): PictureAttrs | undefined => picturesIn(doc).filter(p => p.file === file)[nth];

const isLine = (n: DocNode) => n.type === 'paragraph' || n.type === 'heading';
const textOf = (n: DocNode) => (n.content ?? []).map(x => x.type === 'hardBreak' ? '\n' : x.text ?? '').join('');
/** 文章を行ごとに取り出す。空の行は除く */
export function linesOf(doc: NoteDoc): string[] {
  const lines: string[] = [];
  walk(doc.content, n => { if (isLine(n)) for (const line of textOf(n).split('\n')) if (line) lines.push(line); });
  return lines;
}
export const isFilled = (doc: NoteDoc) => filesIn(doc).size > 0 || linesOf(doc).some(t => t.trim());

/** 書式を除き、ほかの場所に貼れる文字だけにする */
export function asText(doc: NoteDoc): string {
  const rows = (nodes: DocNode[]): string[] => nodes.flatMap(n => {
    if (isLine(n)) return textOf(n).split('\n');
    if (n.type === 'picture') return ['［画像］'];
    if (n.type !== 'bulletList' && n.type !== 'orderedList') return rows(n.content ?? []);
    const from = n.type === 'orderedList' ? Number(n.attrs?.start ?? 1) : null;
    return (n.content ?? []).flatMap((item, i) =>
      rows(item.content ?? []).map((row, j) => j ? `　${row}` : `${from === null ? '・' : `${from + i}. `}${row}`));
  });
  return rows(doc.content).join('\n');
}

/** pictureInで選ぶ画像の書き込みを入れ替えたノート。inkがnullなら画像ごと消す。その画像がなければnull */
export function withInk(doc: NoteDoc, file: string, nth: number, ink: Stroke[] | null): NoteDoc | null {
  let left = nth, found = false;
  const edit = (nodes: DocNode[]): DocNode[] => {
    const next = nodes.flatMap(n => {
      if (n.type === 'picture' && n.attrs!.file === file && left-- === 0) {
        found = true;
        return ink ? [{ ...n, attrs: { ...n.attrs, ink } }] : [];
      }
      return [n.content ? { ...n, content: edit(n.content) } : n];
    });
    return next.length ? next : nodes.length ? [line()] : [];
  };
  const content = edit(doc.content);
  return found ? { type: 'doc', content } : null;
}
