import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { switchToLocal } from './localApi.ts';
import { keepBackedUp } from './backup/keep.ts';
import { openLibrary, type LibraryDb } from './store/db.ts';
import './styles.css';
import { BackupAlert } from './Backup.tsx';
import { currentClient } from './youtube/key.ts';

/** 画面で使う、保存した内容とYouTubeへの入口 */
export const youtube = () => currentClient(__YOUTUBE_API__);
export const now = () => new Date();

/** 保存した内容を開いてから、画面を出す。backupがfalseなら、控えは取らず、ほかの画面に任せる */
export async function start(page: (db: LibraryDb) => ReactNode, { backup = true } = {}) {
  const root = createRoot(document.getElementById('root')!);
  let opened: LibraryDb, stop = () => {};
  const draw = (outdated: boolean) => root.render(<>
    {outdated && (
      <p role="alert" className="banner">アドオンが更新されたため、この画面では保存できません。
        <button className="second" onClick={() => location.reload()}>読み直す</button></p>
    )}
    {backup && <BackupAlert db={opened} now={now} />}
    <>{page(opened)}</>
  </>);
  try {
    const db = opened = await openLibrary({ onOutdated: () => { stop(); draw(true); } });
    switchToLocal({ db, yt: youtube, now });
    draw(false);
    if (backup) stop = keepBackedUp(db, now);
    return db;
  } catch (e) {
    root.render(<p role="alert" className="banner">保存した内容を開けませんでした。{(e as Error).message}</p>);
    return null;
  }
}
