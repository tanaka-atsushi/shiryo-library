import { ApiError } from '../errors.ts';
import type { Changes, ImageRow, LibraryDb } from '../store/db.ts';
import { forget, isGone, quietly, saveFile, type Written } from './files.ts';
import { imagesOf, isEmpty, readAll, type Backup } from './format.ts';

/** markは、入れ直すたびに変わる印。hashは、最後に控えた内容。lastは、最後に書いたデータのファイル */
type Saved = { mark?: string; hash?: string; at?: string; problem?: string; last?: Written };
/** atは最後に控えを取った日時、problemは直前の失敗の理由、sinceは控えていない変更の始まり */
export type BackupState = { at?: string; problem?: string; since?: string };

const CHANNEL = 'library-backup';
const readSaved = async (db: LibraryDb) => await db.get('state', 'backup') as Saved | undefined ?? {};
const readChanges = async (db: LibraryDb) => await db.get('state', 'changes') as Changes | undefined;
async function put(db: LibraryDb, patch: Saved) {
  const tx = db.transaction('state', 'readwrite');
  await tx.store.put({ ...await tx.store.get('backup') as Saved | undefined, ...patch }, 'backup');
  await tx.done;
  const channel = new BroadcastChannel(CHANNEL); // この画面を含め、開いているすべての画面へ知らせる
  channel.postMessage(null);
  channel.close();
}
export async function backupState(db: LibraryDb): Promise<BackupState> {
  const [{ at, problem }, changes] = await Promise.all([readSaved(db), readChanges(db)]);
  return { at, problem, since: changes?.since };
}
export function onBackup(fn: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', fn);
  return () => channel.close();
}

const two = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const newMark = () => [...crypto.getRandomValues(new Uint8Array(4))].map(n => (n % 36).toString(36)).join('');
async function hashOf({ exportedAt: _, ...own }: Backup) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(own)));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
}

/** 控えを取り始めた後の変更は、まだ控えていないものとして残す */
async function settle(db: LibraryDb, before: Changes | undefined, startedAt: string) {
  const tx = db.transaction('state', 'readwrite');
  const now = await tx.store.get('changes') as Changes | undefined;
  if (now?.n === before?.n) await tx.store.delete('changes');
  else await tx.store.put({ ...now, since: startedAt }, 'changes');
  await tx.done;
}

async function saveImage(db: LibraryDb, row: ImageRow) {
  await forget((await saveFile(`images/${row.file}`, row.blob)).id);
  const tx = db.transaction('images', 'readwrite');
  const now = await tx.store.get(row.file); // 書いている間に消えたかもしれない
  if (now) await tx.store.put({ ...now, backedUp: true });
  await tx.done;
}

/**
 * 控えを書く。どの画面から同時に呼んでも、1つずつ動く。
 * allは、控え済みの画像も書き直す。freshは、これまでの控えを上書きしないよう、新しい名前で書く
 */
export const backUp = (db: LibraryDb, now: Date, { all = false, fresh = false } = {}): Promise<'done' | 'empty' | 'unchanged'> =>
  navigator.locks.request('library-backup', async () => {
    const at = now.toISOString();
    const [changes, saved] = await Promise.all([readChanges(db), readSaved(db)]);
    try {
      // 控えのフォルダが消えたり移ったりしていたら、控え済みの画像も含めて書き直す
      if (saved.at && !all) all = !saved.last || await isGone(saved.last.id);
      if (!all && !changes && saved.at && !saved.problem) return 'unchanged';
      const data = await readAll(db, now);
      if (isEmpty(data)) { await settle(db, changes, at); return 'empty'; }
      const hash = await hashOf(data);
      const left: ImageRow[] = [], kept: ImageRow[] = [];
      for (const file of imagesOf(data)) {
        const row = await db.get('images', file);
        if (row) (all || !row.backedUp ? left : kept).push(row);
      }
      const same = !all && hash === saved.hash && !left.length;
      let last = saved.last;
      if (!same) {
        // 書く前に印を残す。途中で止まっても、次も同じ名前で書ける
        const mark = !fresh && saved.mark || newMark();
        if (mark !== saved.mark) await put(db, { mark });
        await quietly(async () => {
          for (const row of left) await saveImage(db, row);
          last = await saveFile(`data-${day(now)}-${mark}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
          // ダウンロード先が変わっていたら、新しい場所だけで戻せるようにする
          if (last.dir !== saved.last?.dir) for (const row of kept) await saveImage(db, row);
        });
      }
      await settle(db, changes, at);
      await put(db, { at, hash, last, problem: undefined });
      if (saved.last && saved.last.id !== last?.id) await forget(saved.last.id);
      return same ? 'unchanged' : 'done';
    } catch (e) {
      const problem = e instanceof ApiError ? e.message : '控えを保存できませんでした。Chromeを開き直して、もう一度試してください';
      if (!(e instanceof ApiError)) console.error(e);
      await put(db, { problem });
      throw new ApiError('backup', problem);
    }
  });
