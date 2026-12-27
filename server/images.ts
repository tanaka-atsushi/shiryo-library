import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { UserError } from './errors.ts';
import { usedImages } from './repo/notes.ts';

export const MAX_IMAGE = 10 * 1024 * 1024;
/** 自分で付けた名前だけを扱う。フォルダの外を指す文字は入り得ない */
export const IMAGE_NAME = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:png|jpg|webp|gif)$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
type Kind = keyof typeof TYPES;
const KEEP_MS = 24 * 3_600_000;
const folder = (dataDir: string) => path.join(dataDir, 'images');

export function detectImage(bytes: Uint8Array): Kind | null {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif';
  return head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'webp' : null;
}

export function saveImage(dataDir: string, bytes: Uint8Array): { file: string } {
  const kind = detectImage(bytes);
  if (!kind) throw new UserError('PNG、JPEG、WebP、GIFの画像を選んでください');
  const file = `${randomUUID()}.${kind}`;
  mkdirSync(folder(dataDir), { recursive: true });
  writeFileSync(path.join(folder(dataDir), file), bytes, { flag: 'wx' });
  return { file };
}

export function readImage(dataDir: string, file: string): { bytes: Uint8Array<ArrayBuffer>; type: string } {
  const full = path.join(folder(dataDir), file);
  if (!IMAGE_NAME.test(file) || !existsSync(full)) throw new UserError('画像が見つかりません', 'notFound', 404);
  return { bytes: new Uint8Array(readFileSync(full)), type: TYPES[file.split('.')[1] as Kind] };
}

/** どのノートからも使われなくなった画像を消す。貼った直後や、削除を取り消す間の画像は残す */
export function cleanOrphans(db: DatabaseSync, dataDir: string, now: Date): number {
  if (!existsSync(folder(dataDir))) return 0;
  const used = usedImages(db);
  const old = readdirSync(folder(dataDir)).filter(f =>
    IMAGE_NAME.test(f) && !used.has(f) && now.getTime() - statSync(path.join(folder(dataDir), f)).mtimeMs > KEEP_MS);
  for (const f of old) unlinkSync(path.join(folder(dataDir), f));
  return old.length;
}
