import type { LibraryDb } from '../store/db.ts';
import { onAnyChange } from '../store/changes.ts';
import { showDownloads } from './files.ts';
import { scheduler } from './schedule.ts';
import { backUp } from './write.ts';

/** 画面を開いている間、控えを自動で取る。失敗の理由はbackUpが残し、画面が知らせる */
export function keepBackedUp(db: LibraryDb, now: () => Date): () => void {
  const run = () => backUp(db, now());
  const { changed, stop } = scheduler(run);
  // 書いている途中で画面が閉じると、ダウンロードの表示が消えたままになる。ほかの画面が書いていなければ戻す
  const tidy = () => navigator.locks.request('library-backup', { ifAvailable: true }, async lock => { if (lock) await showDownloads(); });
  tidy().catch(() => {}).then(run).catch(() => {});
  const unhear = onAnyChange(changed);
  return () => { stop(); unhear(); };
}
