import 'fake-indexeddb/auto';
import { NOW, vid } from '../testing.ts';
import { announce, onLibraryChange } from './changes.ts';
import { openLibrary, write, type LibraryDb } from './db.ts';

let name: string, db: LibraryDb;
const row = (n: number) => ({
  youtubeId: vid(n), sourceUrl: '', customName: null, status: 'unwatched' as const, positionSec: 0, unavailable: false,
  createdAt: NOW.toISOString(), position: 0, tags: [], hasNote: false,
});
const settled = () => new Promise(r => setTimeout(r, 30));
beforeEach(async () => { name = crypto.randomUUID(); db = await openLibrary({ name }); });
afterEach(() => db.close());

test('開き直しても残る', async () => {
  const id = await db.add('videos', row(1) as never);
  db.close();
  db = await openLibrary({ name });
  expect(await db.get('videos', id)).toEqual({ ...row(1), id });
});
test('同じyoutubeIdは入らない', async () => {
  await db.add('videos', row(1) as never);
  await expect(db.add('videos', row(1) as never)).rejects.toThrow();
});
test('途中で失敗したら、1つの取引の変更はすべて取り消す', async () => {
  await expect(write(db, async tx => {
    await tx.objectStore('videos').add(row(1) as never);
    throw new Error('失敗');
  })).rejects.toThrow('失敗');
  expect(await db.count('videos')).toBe(0);
});
test('取引の中で取引を使うと、外側と一緒に決まる', async () => {
  await expect(write(db, async tx => {
    await write(tx, inner => inner.objectStore('videos').add(row(1) as never));
    throw new Error('失敗');
  })).rejects.toThrow('失敗');
  expect(await db.count('videos')).toBe(0);
});
test('保存が決まると別の画面に1回だけ知らせ、自分には知らせない', async () => {
  const elsewhere = vi.fn(), here = vi.fn();
  const other = new BroadcastChannel('library-changes');
  other.onmessage = elsewhere;
  const stop = onLibraryChange(here);
  await write(db, async tx => { await write(tx, t => t.objectStore('videos').add(row(1) as never)); });
  await settled();
  expect([elsewhere.mock.calls.length, here.mock.calls.length]).toEqual([1, 0]);
  await write(db, async () => { throw new Error('失敗'); }).catch(() => {});
  await settled();
  expect(elsewhere).toHaveBeenCalledTimes(1);
  other.postMessage(null);
  await settled();
  expect(here).toHaveBeenCalledTimes(1);
  stop();
  other.postMessage(null);
  await settled();
  expect(here).toHaveBeenCalledTimes(1);
  other.close();
  announce();
});
test('新しい版が開こうとしたら、古い接続は閉じて知らせる', async () => {
  const onOutdated = vi.fn();
  const old = await openLibrary({ name: `${name}-2`, onOutdated });
  await new Promise<void>((ok, no) => {
    const r = indexedDB.open(`${name}-2`, 99);
    r.onsuccess = () => { r.result.close(); ok(); };
    r.onerror = () => no(r.error);
  });
  expect(onOutdated).toHaveBeenCalledTimes(1);
  await expect(old.count('videos')).rejects.toThrow();
  await expect(openLibrary({ name: `${name}-2` })).rejects.toThrow('新しい版');
});
