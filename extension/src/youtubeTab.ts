import { parseYouTubeUrl } from '../../web/src/youtube/parseUrl.ts';

/** timeは、広告中や読み込み中など、位置が分からないときnull */
export type Watching = { youtubeId: string; title: string; time: number | null };

function videoIdOf(url: string | undefined): string | null {
  if (!url?.startsWith('https://www.youtube.com/')) return null;
  const p = parseYouTubeUrl(url);
  return p.kind === 'video' || p.kind === 'both' ? p.videoId : null;
}
/** 見ているタブ。YouTubeのほかはURLを読む権限がないので、ここでnullになる */
async function current() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const youtubeId = videoIdOf(tab?.url);
  return tab?.id !== undefined && youtubeId ? { tabId: tab.id, youtubeId, title: tab.title ?? '' } : null;
}

/**
 * YouTubeのページの中で動く。外の関数や変数は使えない。
 * secがnullなら位置を読み、数ならそこへ移って再生する
 */
function inPage(youtubeId: string, sec: number | null): number | null {
  if (!location.href.includes(youtubeId)) return null; // 別の動画へ移った
  // 次の動画へ移った直後は、URLだけが先に変わり、プレイヤーは前の動画の位置を返す
  const loaded = location.pathname === '/watch' && document.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
  if (loaded && loaded !== youtubeId) return null;
  const box = document.querySelector(location.pathname.startsWith('/shorts/') ? '#shorts-player' : '#movie_player');
  const video = box?.querySelector('video');
  if (!box || !video || box.classList.contains('ad-showing')) return null;
  if (sec !== null) {
    video.currentTime = sec;
    video.play().catch(() => {});
  }
  return video.currentTime;
}
const run = async (tabId: number, youtubeId: string, sec: number | null) => {
  try {
    return (await chrome.scripting.executeScript({ target: { tabId }, func: inPage, args: [youtubeId, sec] }))[0]?.result ?? null;
  } catch { return null; } // ページの読み込み中
};

export const youtubeTab = {
  async read(): Promise<Watching | null> {
    const tab = await current();
    return tab && {
      youtubeId: tab.youtubeId, title: tab.title.replace(/^\(\d+\+?\) /, '').replace(/ - YouTube$/, ''),
      time: await run(tab.tabId, tab.youtubeId, null),
    };
  },
  async seek(youtubeId: string, sec: number): Promise<void> {
    const tab = await current();
    if (tab) await run(tab.tabId, youtubeId, sec);
  },
};
export type YouTubeTab = typeof youtubeTab;

/** 整理ページのタブのまま、動画をYouTubeで開き、横のパネルも出す。整理ページへは、Chromeの「戻る」で帰れる */
export async function openVideo(youtubeId: string, sec: number): Promise<void> {
  const here = await chrome.tabs.getCurrent();
  // パネルは、利用者が押した直後でないと開けない。開けなくても動画は見られるので、先へ進む
  await chrome.sidePanel.open({ windowId: here.windowId }).catch(() => {});
  const at = Math.floor(sec);
  await chrome.tabs.update(here.id!, { url: `https://www.youtube.com/watch?v=${youtubeId}${at ? `&t=${at}s` : ''}` });
}

/**
 * 見ているタブのまま整理ページへ移り、整理ページが狭くならないよう横のパネルを閉じる。タブは増やさない。
 * YouTubeのほかを見ていて、整理ページがすでに開いていれば、そのタブへ移る
 */
export async function openLibraryPage(): Promise<void> {
  const url = chrome.runtime.getURL('library.html');
  const [[here], [open]] = await Promise.all([chrome.tabs.query({ active: true, currentWindow: true }), chrome.tabs.query({ url: `${url}*` })]);
  if (here?.url?.startsWith(url)) { window.close(); return; }
  if (open && !here?.url?.startsWith('https://www.youtube.com/')) {
    await chrome.tabs.update(open.id!, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
  } else await chrome.tabs.update(here!.id!, { url });
  window.close();
}
