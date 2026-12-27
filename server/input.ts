import type { Context } from 'hono';
import type { VideoStatus } from '../shared/types.ts';
import { UserError } from './errors.ts';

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
