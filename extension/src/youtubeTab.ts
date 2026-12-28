import { parseYouTubeUrl } from './youtube/parseUrl.ts';

/** timeは、広告中や読み込み中など、位置が分からないときnull */
export type Watching = { youtubeId: string; title: string; time: number | null; playing: boolean; ended: boolean };
type Reading = { time: number; playing: boolean; ended: boolean };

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
function inPage(youtubeId: string, sec: number | null): Reading | null {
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
  // 見終えるとすぐ次の動画へ移ることがあるので、残り1秒からは見終えたとする
  return { time: video.currentTime, playing: !video.paused, ended: video.ended || video.duration - video.currentTime < 1 };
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
      ...await run(tab.tabId, tab.youtubeId, null) ?? { time: null, playing: false, ended: false },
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

/** ノートのリンクを、見ているタブのまま開く。元のページへは、Chromeの「戻る」で帰れる */
export async function openLink(url: string): Promise<void> {
  const [here] = await chrome.tabs.query({ active: true, currentWindow: true });
  await chrome.tabs.update(here!.id!, { url });
}

/** ノートの画像を、横のパネルより大きい別の窓で開く。窓は1つだけを使い回し、増やさない */
export async function openPicture(videoId: number, file: string, nth: number): Promise<void> {
  const page = chrome.runtime.getURL('picture.html');
  const url = `${page}?${new URLSearchParams({ video: String(videoId), file, nth: String(nth) })}`;
  const [open] = await chrome.tabs.query({ url: `${page}*` });
  if (open) {
    await chrome.tabs.update(open.id!, { url });
    await chrome.windows.update(open.windowId, { focused: true });
    return;
  }
  const { availWidth: w, availHeight: h, availLeft = 0, availTop = 0 } = screen as Screen & { availLeft?: number; availTop?: number };
  const part = (n: number, by: number) => Math.round(n * by);
  await chrome.windows.create({ url, type: 'popup', width: part(w, .92), height: part(h, .92), left: availLeft + part(w, .04), top: availTop + part(h, .04) });
}

/**
 * 見ているタブのまま整理ページへ移る。タブは増やさない。
 * YouTubeのほかを見ていて、整理ページがすでに開いていれば、そのタブへ移る
 */
async function showLibrary(here: chrome.tabs.Tab): Promise<void> {
  const url = chrome.runtime.getURL('library.html');
  if (here.url?.startsWith(url)) return;
  const [open] = here.url?.startsWith('https://www.youtube.com/') ? [] : await chrome.tabs.query({ url: `${url}*` });
  if (open) {
    await chrome.tabs.update(open.id!, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
  } else await chrome.tabs.update(here.id!, { url });
}

/** 横のパネルから整理ページへ移る。整理ページが狭くならないよう、パネルは閉じる */
export async function openLibraryPage(): Promise<void> {
  const [here] = await chrome.tabs.query({ active: true, currentWindow: true });
  await showLibrary(here!);
  window.close();
}

/** ツールバーのアイコンを押したとき。動画のページなら横のパネルを出し、ほかなら整理ページへ移る */
export async function pressIcon(here: chrome.tabs.Tab): Promise<void> {
  // すでに開いているパネルには閉じてもらう。開いていなければ、受け取る相手がなく失敗する
  chrome.runtime.sendMessage({ iconPressed: here.windowId }).catch(() => {});
  // パネルは、押した直後でないと開けない。何も待たずに開く
  if (videoIdOf(here.url)) await chrome.sidePanel.open({ windowId: here.windowId });
  else await showLibrary(here);
}
/** 開いているパネルが、自分のウィンドウでアイコンが押されたことを知る。どのウィンドウのパネルかは、パネル自身しか分からない */
export function onIconPressed(fn: () => void): () => void {
  const hear = async (m: unknown) => {
    const at = (m as { iconPressed?: number }).iconPressed;
    if (at !== undefined && at === (await chrome.windows.getCurrent()).id) fn();
  };
  const listen = (m: unknown) => { hear(m); }; // Promiseを返すと、返事を待たせてしまう
  chrome.runtime.onMessage.addListener(listen);
  return () => chrome.runtime.onMessage.removeListener(listen);
}
