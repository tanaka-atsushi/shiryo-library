import { COLORS, WIDTHS } from '../shared/ink.ts';
import { isLook, isWeb, LOOKS, MAX_INDENT, SIDES, type LookAttrs } from '../shared/look.ts';
import type { DocMark, DocNode, NoteDoc, OldBlock } from '../shared/noteDoc.ts';
import type { Stroke, VideoStatus } from '../shared/types.ts';
import { ApiError } from '../errors.ts';
import { IMAGE_NAME } from './images.ts';

type Body = Record<string, unknown>;
const bad = (what: string): never => { throw new ApiError('invalid', `${what}の指定が正しくありません`); };

export const ids = (v: unknown): number[] =>
  Array.isArray(v) && v.every(x => Number.isSafeInteger(x) && x > 0) ? v : bad('動画');
export const text = (v: unknown, what: string, max = 500): string =>
  typeof v === 'string' && v.length <= max ? v : bad(what);
export const texts = (v: unknown, what: string): string[] =>
  Array.isArray(v) ? v.map(x => text(x, what, 100)) : bad(what);
export const status = (v: unknown): VideoStatus =>
  v === 'unwatched' || v === 'watching' || v === 'watched' ? v : bad('視聴状況');
export const seconds = (v: unknown, what = '再生位置'): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : bad(what);
export const captions = (v: unknown): string => text(v, '字幕', 200);
export const timeSec = (v: unknown): number | null => v === null ? null : Math.floor(seconds(v, '時刻'));
export const memoBody = (v: unknown): string => text(v, 'メモ', 5000).trim() || bad('メモ');
/** 省略されていればundefinedのまま返す */
export const opt = <T>(v: unknown, read: (v: unknown) => T): T | undefined => v === undefined ? undefined : read(v);
export const orNull = <T>(v: unknown, read: (v: unknown) => T): T | null => v === null ? null : read(v);

export const rev = (v: unknown): number => Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : bad('ノートの版');
const body = (v: unknown) => (typeof v === 'object' && v ? v : {}) as Body;
function stroke(v: unknown, ratio: number): Stroke {
  const { tool, color, width, points } = body(v);
  const within = (n: unknown, max: number) => typeof n === 'number' && n >= 0 && n <= max;
  if ((tool !== 'pen' && tool !== 'marker') || !Object.values(COLORS).includes(color as string) || !WIDTHS[tool].includes(width as number)
    || !Array.isArray(points) || !points.length
    // 縦の端は、位置を丸めた分だけ余裕を見る
    || !points.every(p => Array.isArray(p) && p.length === 2 && within(p[0], 1000) && within(p[1], 1000 * ratio + 0.1))) return bad('書き込み');
  return { tool, color: color as string, width: width as number, points };
}
/** 画像の名前、縦横の比、書き込みの線 */
export function picture(v: unknown) {
  const { file, ratio, ink } = body(v);
  if (typeof file !== 'string' || !IMAGE_NAME.test(file)) return bad('画像');
  if (typeof ratio !== 'number' || !(ratio > 0 && ratio < 1e5)) return bad('画像の大きさ');
  return { file, ratio, ink: Array.isArray(ink) ? ink.map(s => stroke(s, ratio)) : bad('書き込み') };
}

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'picture'];
const INSIDE: Record<string, string[]> = {
  doc: BLOCKS, blockquote: BLOCKS, listItem: BLOCKS, bulletList: ['listItem'], orderedList: ['listItem'],
  paragraph: ['text', 'hardBreak'], heading: ['text', 'hardBreak'],
};
const PLAIN = ['bold', 'italic', 'underline', 'strike'];
/** 決めておいた値だけを残す。既定のままの値は省く */
const kept = (attrs: Body) => { const left = Object.entries(attrs).filter(([, v]) => v !== undefined); return left.length ? { attrs: Object.fromEntries(left) } : {}; };
const known = (v: unknown, ok: boolean) => v === undefined || v === null ? undefined : ok ? v : bad('ノートの書式');

function mark(v: unknown): DocMark {
  const { type, attrs } = body(v), a = body(attrs);
  if (PLAIN.includes(type as string)) return { type: type as string };
  if (type === 'link') return typeof a.href === 'string' && isWeb(a.href) ? { type, attrs: { href: a.href } } : bad('リンク先');
  if (type !== 'look') return bad('ノートの書式');
  return { type, ...kept(Object.fromEntries((Object.keys(LOOKS) as (keyof LookAttrs)[]).map(name => [name, known(a[name], isLook(name, a[name]))]))) };
}
function attrsOf(type: string, a: Body): { attrs?: Body } {
  if (type === 'picture') return { attrs: picture(a) };
  if (type === 'heading' && a.level !== 3) return bad('見出し');
  const styled = type === 'paragraph' || type === 'heading', { indent } = a;
  return kept({
    level: type === 'heading' ? 3 : undefined,
    align: styled ? known(a.align, SIDES.includes(a.align as string)) : undefined,
    indent: styled || type === 'bulletList' || type === 'orderedList'
      ? known(indent, Number.isInteger(indent) && (indent as number) >= 0 && (indent as number) <= MAX_INDENT) || undefined : undefined,
    // ほかから貼ったリストの番号は、数でないことがある
    start: type === 'orderedList' && Number.isSafeInteger(a.start) && a.start !== 1 ? a.start : undefined,
  });
}
const MAX_TEXT = 2_000_000, MAX_DEPTH = 200;
/** 学びノートの中身。編集欄が開ける形であることを確かめ、既定のままの値を省く */
export function doc(v: unknown): NoteDoc {
  let size = 0;
  const inside = (list: unknown, parent: string, depth: number): DocNode[] => Array.isArray(list) && depth < MAX_DEPTH ? list.map(x => {
    const n = body(x), type = n.type as string;
    if (!INSIDE[parent]!.includes(type)) return bad('ノート');
    if (type === 'text' || type === 'hardBreak') {
      const marks = n.marks === undefined ? [] : Array.isArray(n.marks) ? n.marks.map(mark) : bad('ノートの書式');
      const more = marks.length ? { marks } : {};
      if (type === 'hardBreak') return { type, ...more };
      const t = text(n.text, 'ノートの文章', MAX_TEXT) || bad('ノートの文章');
      if ((size += t.length) > MAX_TEXT) return bad('ノートの文章');
      return { type, ...more, text: t };
    }
    const attrs = attrsOf(type, body(n.attrs));
    if (type === 'picture') return { type, ...attrs };
    const content = n.content === undefined ? [] : inside(n.content, type, depth + 1);
    const line = type === 'paragraph' || type === 'heading';
    if (!line && !content.length || type === 'listItem' && content[0]!.type !== 'paragraph') return bad('ノート');
    return { type, ...attrs, ...(content.length ? { content } : {}) };
  }) : bad('ノート');
  const { type, content } = body(v);
  const nodes = type === 'doc' ? inside(content, 'doc', 0) : bad('ノート');
  return nodes.length ? { type: 'doc', content: nodes } : bad('ノート');
}

function oldBlock(v: unknown): OldBlock {
  const b = body(v), id = text(b.id, 'ノート', 100) || bad('ノート');
  if (b.kind === 'text') return { id, kind: 'text', text: text(b.text, 'ノートの文章', 100_000) };
  if (b.kind !== 'image') return bad('ノート');
  return { id, kind: 'image', ...picture(b), timeSec: timeSec(b.timeSec ?? null), caption: text(b.caption, '画像の説明', 5000) };
}
/** 書式を付けられなかった頃のノート */
export function oldBlocks(v: unknown): OldBlock[] {
  const list = Array.isArray(v) ? v.map(oldBlock) : bad('ノート');
  return new Set(list.map(b => b.id)).size === list.length ? list : bad('ノート');
}
