import { openLibrary } from '../../web/src/store/db.ts';
import { currentClient } from '../../web/src/youtube/key.ts';
import { refreshDue } from '../../web/src/youtube/refresh.ts';
import { keepDaily } from './daily.ts';

// ツールバーのボタンで、横のパネルを開く
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

/** YouTubeの情報を期限の前に取り直し、過ぎたものは消す */
keepDaily('refresh', async () => {
  try {
    const db = await openLibrary();
    try { await refreshDue({ db, yt: await currentClient(__YOUTUBE_API__), now: () => new Date() }); } finally { db.close(); }
  } catch (e) {
    console.error('YouTubeの情報を更新できませんでした', e);
  }
});
