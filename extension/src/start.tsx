import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { switchToLocal } from './localApi.ts';
import { restoreDownloads } from './backup/files.ts';
import { openLibrary, type LibraryDb } from './store/db.ts';
import './styles.css';
import { currentClient } from './youtube/account.ts';

/** 画面で使う、保存した内容とYouTubeへの入口 */
export const youtube = () => currentClient(__YOUTUBE_API__);
export const now = () => new Date();

/** 保存した内容を開いてから、画面を出す */
export async function start(page: (db: LibraryDb) => ReactNode) {
  const root = createRoot(document.getElementById('root')!);
  let opened: LibraryDb;
  const draw = (outdated: boolean) => root.render(<>
    {outdated && (
      <p role="alert" className="banner">アドオンが更新されたため、この画面では保存できません。
        <button className="second" onClick={() => location.reload()}>読み直す</button></p>
    )}
    <>{page(opened)}</>
  </>);
  try {
    const db = opened = await openLibrary({ onOutdated: () => draw(true) });
    switchToLocal({ db, yt: youtube, now });
    draw(false);
    restoreDownloads().catch(() => {});
    return db;
  } catch (e) {
    root.render(<p role="alert" className="banner">保存した内容を開けませんでした。{(e as Error).message}</p>);
    return null;
  }
}
