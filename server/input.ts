import type { Context } from 'hono';
import { COLORS, WIDTHS } from '../shared/ink.ts';
import type { NoteBlock, Stroke, VideoStatus } from '../shared/types.ts';
import { UserError } from './errors.ts';
import { IMAGE_NAME } from './images.ts';

type Body = Record<string, unknown>;
const bad = (what: string): never => { throw new UserError(`${what}の指定が正しくありません`); };

export async function readBody(c: Context): Promise<Body> {
  const body: unknown = await c.req.json().catch(() => null);
  return typeof body === 'object' && body && !Array.isArray(body) ? body as Body : bad('入力');
}
export const id = (v: unknown, what = '番号'): number => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  return Number.isSafeInteger(n) && (n as number) > 0 ? n as number : bad(what);
};
export const ids = (v: unknown): number[] =>
  Array.isArray(v) && v.every(x => Number.isSafeInteger(x) && x > 0) ? v : bad('動画');
export const text = (v: unknown, what: string, max = 500): string =>
  typeof v === 'string' && v.length <= max ? v : bad(what);
export const texts = (v: unknown, what: string): string[] =>
  Array.isArray(v) && v.length <= 100 ? v.map(x => text(x, what, 100)) : bad(what);
export const status = (v: unknown): VideoStatus =>
  v === 'unwatched' || v === 'watching' || v === 'watched' ? v : bad('視聴状況');
export const seconds = (v: unknown, what = '再生位置'): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : bad(what);
export const timeSec = (v: unknown): number | null => v === null ? null : Math.floor(seconds(v, '時刻'));
export const memoBody = (v: unknown): string => text(v, 'メモ', 5000).trim() || bad('メモ');
/** 省略されていればundefinedのまま返す */
export const opt = <T>(v: unknown, read: (v: unknown) => T): T | undefined => v === undefined ? undefined : read(v);
export const orNull = <T>(v: unknown, read: (v: unknown) => T): T | null => v === null ? null : read(v);

export const rev = (v: unknown): number => Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : bad('ノートの版');
function stroke(v: unknown, ratio: number): Stroke {
  const { tool, color, width, points } = (typeof v === 'object' && v ? v : {}) as Body;
  const within = (n: unknown, max: number) => typeof n === 'number' && n >= 0 && n <= max;
  if ((tool !== 'pen' && tool !== 'marker') || !Object.values(COLORS).includes(color as string) || !WIDTHS[tool].includes(width as number)
    || !Array.isArray(points) || !points.length
    // 縦の端は、位置を丸めた分だけ余裕を見る
    || !points.every(p => Array.isArray(p) && p.length === 2 && within(p[0], 1000) && within(p[1], 1000 * ratio + 0.1))) return bad('書き込み');
  return { tool, color: color as string, width: width as number, points };
}
function block(v: unknown): NoteBlock {
  const b = (typeof v === 'object' && v ? v : {}) as Body;
  const id = text(b.id, 'ノート', 100) || bad('ノート');
  if (b.kind === 'text') return { id, kind: 'text', text: text(b.text, 'ノートの文章', 100_000) };
  if (b.kind !== 'image') return bad('ノート');
  const { file, ratio } = b;
  if (typeof file !== 'string' || !IMAGE_NAME.test(file)) return bad('画像');
  if (typeof ratio !== 'number' || !(ratio > 0 && ratio < 1e5)) return bad('画像の大きさ');
  return { id, kind: 'image', file, ratio, timeSec: timeSec(b.timeSec ?? null), caption: text(b.caption, '画像の説明', 5000), ink: Array.isArray(b.ink) ? b.ink.map(s => stroke(s, ratio)) : bad('書き込み') };
}
export function blocks(v: unknown): NoteBlock[] {
  const list = Array.isArray(v) ? v.map(block) : bad('ノート');
  return new Set(list.map(b => b.id)).size === list.length ? list : bad('ノート');
}
