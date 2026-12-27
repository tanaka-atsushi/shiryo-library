import 'fake-indexeddb/auto';
import { NOW, freshDb, images, vid } from '../testing.ts';
import type { LibraryDb } from './db.ts';
import { cleanOrphans, detectImage, readImage, saveImage } from './images.ts';
import { saveNote } from './notes.ts';
import { insertVideo } from './videos.ts';

let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); await insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => db.close());
const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const hoursLater = (n: number) => new Date(NOW.getTime() + n * 3_600_000);

test('拡張子ではなく中身で判定する', () => {
  for (const kind of ['png', 'jpg', 'gif', 'webp'] as const) expect(detectImage(images[kind]())).toBe(kind);
  expect(detectImage(new TextEncoder().encode('<html><script>'))).toBeNull();
  expect(detectImage(new Uint8Array())).toBeNull();
});
test('保存した画像を、そのまま読める', async () => {
  const { file } = await saveImage(db, blob(images.png()), NOW);
  expect(file).toMatch(/^[0-9a-f-]{36}\.png$/);
  const got = await readImage(db, file);
  expect(got.type).toBe('image/png');
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(images.png());
  expect(await db.get('images', file)).toMatchObject({ savedAt: NOW.toISOString(), backedUp: false });
});
test('画像でないものと、10MBを超える画像は断る', async () => {
  await expect(saveImage(db, blob(new TextEncoder().encode('<html>')), NOW)).rejects.toThrow('PNG、JPEG、WebP、GIFの画像を選んでください');
  await expect(saveImage(db, blob(images.png(10 * 1024 * 1024 + 1)), NOW)).rejects.toMatchObject({ code: 'tooLarge' });
  expect(await db.count('images')).toBe(0);
  await saveImage(db, blob(images.png(10 * 1024 * 1024)), NOW);
});
test('ない画像は、見つからないと伝える', async () =>
  await expect(readImage(db, `${crypto.randomUUID()}.png`)).rejects.toMatchObject({ code: 'notFound' }));
test('使われていない画像は24時間後に消し、使っている画像は残す', async () => {
  const used = (await saveImage(db, blob(images.png()), NOW)).file;
  await saveImage(db, blob(images.jpg()), NOW);
  await saveNote(db, 1, 0, [{ id: 'a', kind: 'image', file: used, ratio: 1, timeSec: null, caption: '', ink: [] }], NOW);
  expect(await cleanOrphans(db, hoursLater(23), new Set())).toBe(0);
  expect(await cleanOrphans(db, hoursLater(25), new Set())).toBe(1);
  expect(await db.getAllKeys('images')).toEqual([used]);
});
test('長く使っていた画像も、外してから24時間は、元に戻せるように残す', async () => {
  const { file } = await saveImage(db, blob(images.png()), NOW);
  const block = { id: 'a', kind: 'image' as const, file, ratio: 1, timeSec: null, caption: '', ink: [] };
  await saveNote(db, 1, 0, [block], NOW);
  await saveNote(db, 1, 1, [], hoursLater(1000));
  expect(await cleanOrphans(db, hoursLater(1023), new Set())).toBe(0);
  await saveNote(db, 1, 2, [block], hoursLater(1023)); // 元に戻す
  await saveNote(db, 1, 3, [], hoursLater(2000));
  expect(await cleanOrphans(db, hoursLater(2023), new Set())).toBe(0); // 前に外した日時は引き継がない
  expect(await cleanOrphans(db, hoursLater(2025), new Set())).toBe(1);
});
test('まだ保存できていない下書きの画像は、日がたっても消さない', async () => {
  const { file } = await saveImage(db, blob(images.png()), NOW);
  expect(await cleanOrphans(db, hoursLater(100), new Set([file]))).toBe(0);
  expect(await cleanOrphans(db, hoursLater(100), new Set())).toBe(1);
});
