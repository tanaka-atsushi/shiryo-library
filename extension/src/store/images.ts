import { ApiError } from '../errors.ts';
import { write, type LibraryDb } from './db.ts';
import { usedImages } from './notes.ts';

export const MAX_IMAGE = 10 * 1024 * 1024;
/** 自分で付けた名前だけを扱う。控えのファイル名にもなるため、フォルダの外を指す文字は入れない */
export const IMAGE_NAME = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:png|jpg|webp|gif)$/;
export const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
type Kind = keyof typeof TYPES;
const KEEP_MS = 24 * 3_600_000;

export function detectImage(bytes: Uint8Array): Kind | null {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif';
  return head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'webp' : null;
}

export async function saveImage(db: LibraryDb, image: Blob, now: Date): Promise<{ file: string }> {
  if (image.size > MAX_IMAGE) throw new ApiError('tooLarge', '画像は1枚10MBまでです');
  const bytes = await image.arrayBuffer(); // 取引の中では待てないので、先に読み終える
  const kind = detectImage(new Uint8Array(bytes));
  if (!kind) throw new ApiError('invalid', 'PNG、JPEG、WebP、GIFの画像を選んでください');
  const file = `${crypto.randomUUID()}.${kind}`;
  const blob = new Blob([bytes], { type: TYPES[kind] });
  await write(db, tx => tx.objectStore('images').add({ file, blob, savedAt: now.toISOString(), backedUp: false }));
  return { file };
}

export async function readImage(db: LibraryDb, file: string): Promise<Blob> {
  const row = await db.get('images', file);
  if (!row) throw new ApiError('notFound', '画像が見つかりません');
  return row.blob;
}

/** どのノートからも使われなくなった画像を消す。貼った直後や、削除を取り消す間の画像と、keepの画像は残す */
export const cleanOrphans = (db: LibraryDb, now: Date, keep: Set<string>): Promise<number> => write(db, async tx => {
  const images = tx.objectStore('images');
  const used = await usedImages(tx);
  const old: string[] = [];
  for (let c = await images.openCursor(); c; c = await c.continue()) {
    if (!used.has(c.key) && !keep.has(c.key) && now.getTime() - Date.parse(c.value.unusedSince ?? c.value.savedAt) > KEEP_MS) old.push(c.key);
  }
  await Promise.all(old.map(file => images.delete(file)));
  return old.length;
});
