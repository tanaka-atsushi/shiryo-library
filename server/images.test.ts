import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { cleanOrphans, detectImage, saveImage } from './images.ts';
import { saveNote } from './repo/notes.ts';
import { insertVideo } from './repo/videos.ts';
import { NOW, images, vid } from './testing.ts';

let db: DatabaseSync, dir: string;
beforeEach(() => { db = openDb(':memory:'); dir = mkdtempSync(path.join(tmpdir(), 'ytlib-img-')); insertVideo(db, { youtubeId: vid(1), sourceUrl: '' }, NOW); });
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
const req = (url: string, init: RequestInit = {}) =>
  createApp({ db, dataDir: dir, now: () => NOW }).request(`http://127.0.0.1:4317${url}`, { ...init, headers: { host: '127.0.0.1:4317' } });
const upload = (bytes: Uint8Array) => req('/api/images', { method: 'POST', body: bytes as BodyInit });
const hoursLater = (n: number) => new Date(Date.now() + n * 3_600_000);

test('拡張子ではなく中身で判定する', () => {
  for (const kind of ['png', 'jpg', 'gif', 'webp'] as const) expect(detectImage(images[kind]())).toBe(kind);
  expect(detectImage(Buffer.from('<html><script>'))).toBeNull();
  expect(detectImage(new Uint8Array())).toBeNull();
});
test('保存した画像を、そのまま読める', async () => {
  const res = await upload(images.png());
  expect(res.status).toBe(200);
  const { file } = await res.json() as { file: string };
  expect(file).toMatch(/^[0-9a-f-]{36}\.png$/);
  const got = await req(`/api/images/${file}`);
  expect([got.status, got.headers.get('content-type'), got.headers.get('x-content-type-options')]).toEqual([200, 'image/png', 'nosniff']);
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(images.png());
});
test('画像でないものは断る', async () => {
  const res = await upload(Buffer.from('<html>'));
  expect([res.status, (await res.json() as any).error.message]).toEqual([400, 'PNG、JPEG、WebP、GIFの画像を選んでください']);
});
test('10MBちょうどは受け取り、超える画像は413', async () => {
  expect((await upload(images.png(10 * 1024 * 1024))).status).toBe(200);
  expect((await upload(images.png(10 * 1024 * 1024 + 1))).status).toBe(413);
});
test('data/images の外は読めない', async () => {
  writeFileSync(path.join(dir, '.env'), 'secret');
  for (const p of ['..%2F..%2F.env', '..%2F.env', '..%5C.env', 'x.png', `${crypto.randomUUID()}.png`]) {
    expect([p, (await req(`/api/images/${p}`)).status]).toEqual([p, 404]);
  }
});
test('使われていない画像は24時間後に消し、使っている画像とほかのファイルは残す', () => {
  const used = saveImage(dir, images.png()).file, unused = saveImage(dir, images.jpg()).file;
  writeFileSync(path.join(dir, 'images', 'メモ.txt'), '自分で置いたもの');
  saveNote(db, 1, 0, [{ id: 'a', kind: 'image', file: used, ratio: 1, timeSec: null, caption: '', ink: [] }], NOW);
  expect(cleanOrphans(db, dir, hoursLater(23))).toBe(0);
  expect(cleanOrphans(db, dir, hoursLater(25))).toBe(1);
  expect(readdirSync(path.join(dir, 'images'))).not.toContain(unused);
  expect(readdirSync(path.join(dir, 'images'))).toContain('メモ.txt');
  expect(new Uint8Array(readFileSync(path.join(dir, 'images', used)))).toEqual(images.png());
});
test('画像をまだ1枚も置いていなくても動く', () => expect(cleanOrphans(db, dir, hoursLater(25))).toBe(0));
