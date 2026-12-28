import { ApiError } from '../errors.ts';
import type { LibraryDb } from '../store/db.ts';
import { LOCK, quietly, saveFile } from './files.ts';
import { imagesOf, isEmpty, readAll } from './format.ts';

/** 最後に控えを取った日時。まだならundefined */
export const lastBackup = async (db: LibraryDb) => (await db.get('state', 'backup') as { at?: string } | undefined)?.at;

const CHANNEL = 'library-backup';
/** 控えを取ったことを、この画面を含め、開いているすべての画面で受け取る */
export function onBackup(fn: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', fn);
  return () => channel.close();
}
function announceBackup() {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
}

const two = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const newMark = () => [...crypto.getRandomValues(new Uint8Array(4))].map(n => (n % 36).toString(36)).join('');

/** 控えを書く。前の控えを上書きしないよう、毎回新しい名前にする。どの画面から同時に呼んでも、1つずつ動く */
export const backUp = (db: LibraryDb, now: Date): Promise<'done' | 'empty'> =>
  navigator.locks.request(LOCK, async () => {
    try {
      const data = await readAll(db, now);
      if (isEmpty(data)) return 'empty';
      await quietly(async () => {
        for (const file of imagesOf(data)) {
          const row = await db.get('images', file);
          if (row) await saveFile(`images/${file}`, row.blob);
        }
        await saveFile(`data-${day(now)}-${newMark()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
      });
      await db.put('state', { at: now.toISOString() }, 'backup');
      announceBackup();
      return 'done';
    } catch (e) {
      if (e instanceof ApiError) throw e;
      console.error(e);
      throw new ApiError('backup', '控えを保存できませんでした。Chromeを開き直して、もう一度試してください');
    }
  });
