import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { NOW, freshDb, vid } from '../testing.ts';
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

describe('前の版の保存を開く', () => {
  /** 書式のない頃の版で、保存を作る */
  async function oldLibrary(notes: unknown[]) {
    const old = await openDB(`${name}-old`, 1, { upgrade(db) {
      const videos = db.createObjectStore('videos', { keyPath: 'id', autoIncrement: true });
      videos.createIndex('youtubeId', 'youtubeId', { unique: true }); videos.createIndex('position', 'position');
      db.createObjectStore('meta', { keyPath: 'videoId' });
      db.createObjectStore('themes', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('themeVideos', { keyPath: ['themeId', 'videoId'] }).createIndex('videoId', 'videoId');
      db.createObjectStore('memos', { keyPath: 'id', autoIncrement: true }).createIndex('videoId', 'videoId');
      db.createObjectStore('notes', { keyPath: 'videoId' });
      db.createObjectStore('images', { keyPath: 'file' });
      db.createObjectStore('state');
    } });
    await old.add('videos', { ...row(1), hasNote: true });
    for (const n of notes) await old.add('notes', n);
    await old.put('state', { mark: 'abcd', hash: 'x', at: NOW.toISOString() }, 'backup');
    old.close();
    return openLibrary({ name: `${name}-old` });
  }
  const ink = [{ tool: 'pen', color: '#e0263c', width: 6, points: [[1, 2]] }];
  const image = { id: 'b', kind: 'image', file: 'x.png', ratio: 0.5, timeSec: 75, caption: '図の説明', ink };
  test('書いてあったノートを、画像、書き込み、説明ごと引き継ぐ。版と日時はそのまま', async () => {
    const at = { rev: 7, updatedAt: NOW.toISOString() };
    const next = await oldLibrary([{ videoId: 1, ...at, blocks: [{ id: 'a', kind: 'text', text: '一行目\n二行目' }, image, { id: 'c', kind: 'text', text: '' }] }, { videoId: 2, ...at, blocks: [] }]);
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    expect(await next.getAll('notes')).toEqual([
      { videoId: 1, ...at, doc: { type: 'doc', content: [p('一行目'), p('二行目'), { type: 'picture', attrs: { file: 'x.png', ratio: 0.5, ink } }, p('図の説明')] } },
      { videoId: 2, ...at, doc: { type: 'doc', content: [{ type: 'paragraph' }] } }]);
    expect(await next.get('videos', 1)).toEqual({ ...row(1), id: 1, hasNote: true });
    next.close();
  });
  test('次の控えは新しい名前で書き、変える前の控えを上書きしない', async () => {
    const next = await oldLibrary([]);
    expect(await next.get('state', 'backup')).toEqual({ at: NOW.toISOString() });
    next.close();
  });
  test('変えられないノートがあれば、何も変えずに失敗し、前の版のまま残す', async () => {
    const old = { videoId: 1, rev: 1, updatedAt: '', blocks: [image] }, broken = { videoId: 2, rev: 1, updatedAt: '' };
    await expect(oldLibrary([old, broken])).rejects.toThrow();
    const same = await openDB(`${name}-old`, 1); expect(await same.getAll('notes')).toEqual([old, broken]); same.close();
  });
  test('開き直しても、もう一度は変えない', async () => {
    (await oldLibrary([{ videoId: 1, rev: 1, updatedAt: '', blocks: [image] }])).close();
    const again = await openLibrary({ name: `${name}-old` });
    expect((await again.get('notes', 1))!.doc.content).toHaveLength(2);
    again.close();
  });
  test('新しく作ったときは、変えるものがない', async () => { const db = await freshDb(); expect(await db.count('state')).toBe(0); db.close(); });
  afterEach(() => deleteDB(`${name}-old`));
});
