import { openLibrary } from './store/db.ts';
import { currentClient } from './youtube/account.ts';
import { refreshDue } from './youtube/refresh.ts';
import { keepDaily } from './daily.ts';
import { pressIcon } from './youtubeTab.ts';

// 見ているページで動きを変えるので、Chromeに任せず自分で開く。前の版の設定が残っているので、必ず切る
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
chrome.action.onClicked.addListener(tab => { pressIcon(tab).catch(e => console.error('画面を開けませんでした', e)); });

// 前の版が保存していたAPIキーは、もう使わないので消す
chrome.runtime.onInstalled.addListener(() => { chrome.storage.local.remove('youtubeApiKey'); });

/** YouTubeの情報を期限の前に取り直し、過ぎたものは消す */
keepDaily('refresh', async () => {
  try {
    const db = await openLibrary();
    try { await refreshDue({ db, yt: await currentClient(__YOUTUBE_API__), now: () => new Date() }); } finally { db.close(); }
  } catch (e) {
    console.error('YouTubeの情報を更新できませんでした', e);
  }
});
