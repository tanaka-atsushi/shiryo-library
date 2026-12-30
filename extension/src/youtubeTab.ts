import { parseYouTubeUrl } from './youtube/parseUrl.ts';

/**
 * timeは、広告中や読み込み中など、位置が分からないときnull。
 * captionsは今の字幕（書き方はVideoのcaptionsと同じ）で、分からないときnull。pickedは、この動画の字幕を利用者が変えたか

 * loopは、覚えているループの区間
 */
export type Watching = { youtubeId: string; title: string; time: number | null; playing: boolean; ended: boolean; captions: string | null; picked: boolean; loop: Loop | null };
/** 繰り返す区間（秒）。toがnullなら、まだ終わりを決めていない */
export type Loop = { from: number; to: number | null };
type Reading = Omit<Watching, 'youtubeId' | 'title'>;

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

type Track = { vss_id?: string; translationLanguage?: { languageCode: string; languageName: string } };
/** YouTubeのプレイヤーの、字幕の仕組み。説明書にはなく、変わることがある */
type Player = Element & {
  isSubtitlesOn(): boolean; toggleSubtitles(): void; toggleSubtitlesOn(): void;
  getOption(module: 'captions', name: string, o?: { includeAsr: true }): unknown; setOption(module: 'captions', name: 'track', track: Track): void;
};
/** ページに置いておく、字幕の操作の記録。beforeは最後に操作する前の字幕 */
type Mine = { youtubeId: string; before: string | null; picked: boolean; now: () => string | null };

type Move = { sec: number } | { by: number } | { loop: true };
/**
 * YouTubeのページの中で動く。外の関数や変数は使えない。
 * moveがnullなら位置を読み、secならそこへ移って再生し、byなら今の位置からその秒数だけ動かし、loopならループを次の段階へ進める。wantがあれば、その字幕にする
 */
function inPage(youtubeId: string, move: Move | null, want: string | null): Reading | null {
  if (!location.href.includes(youtubeId)) return null; // 別の動画へ移った
  // 次の動画へ移った直後は、URLだけが先に変わり、プレイヤーは前の動画の位置を返す
  const loaded = location.pathname === '/watch' && document.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
  if (loaded && loaded !== youtubeId) return null;
  const box = document.querySelector(location.pathname.startsWith('/shorts/') ? '#shorts-player' : '#movie_player');
  const video = box?.querySelector('video');
  if (!box || !video || box.classList.contains('ad-showing')) return null;
  // ループの区間は「動画のID 始め 終わり」と、プレイヤーの要素に書いておく。パネルが別のタブを見ていても続く
  const marks = (box as HTMLElement).dataset;
  const readLoop = (): Loop | null => {
    const [id, from, to] = marks.shiryoLoop?.split(' ') ?? [];
    return id === youtubeId ? { from: Number(from), to: to ? Number(to) : null } : null;
  };
  const jump = (to: number) => { video.currentTime = to; video.play().catch(() => {}); };
  const w = window as unknown as { shiryoLibrary?: Mine; shiryoLoops?: boolean };
  if (move && 'loop' in move) {
    if (!w.shiryoLoops) {
      w.shiryoLoops = true;
      let timer: ReturnType<typeof setTimeout>;
      const turn = () => {
        clearTimeout(timer);
        for (const el of document.querySelectorAll<HTMLElement>('[data-shiryo-loop]')) {
          const v = el.querySelector('video'), [id, from, to] = el.dataset.shiryoLoop!.split(' ');
          if (!v || el.classList.contains('ad-showing')) continue;
          if (!location.href.includes(id!)) { delete el.dataset.shiryoLoop; continue; }
          if (!to) continue;
          const rest = Number(to) - v.currentTime;
          if (rest <= .02 || v.currentTime < Number(from) - .3) v.currentTime = Number(from);
          // 知らせは約0.25秒おきなので、終わりが近ければ、その時刻に確かめる
          else if (!v.paused && rest < 1) timer = setTimeout(turn, rest / v.playbackRate * 1000);
        }
      };
      document.addEventListener('timeupdate', turn, true);
    }
    const now = video.currentTime, loop = readLoop();
    if (!loop) marks.shiryoLoop = `${youtubeId} ${now}`;
    else if (loop.to === null) {
      // 最後まで行くと次の動画へ移ってしまうので、その少し前で折り返す
      const [from, to] = [loop.from, Math.min(now, (video.duration || Infinity) - .3)].sort((a, b) => a - b) as [number, number];
      if (to - from >= 1) { marks.shiryoLoop = `${youtubeId} ${from} ${to}`; jump(from); }
    } else { delete marks.shiryoLoop; jump(loop.to); }
  } else if (move && 'by' in move) video.currentTime = Math.max(0, video.currentTime + move.by);
  else if (move) {
    const loop = readLoop();
    if (loop && loop.to !== null && (move.sec < Math.floor(loop.from) || move.sec > loop.to)) delete marks.shiryoLoop;
    jump(move.sec);
  }
  let captions: string | null = null, picked = false;
  try { // 字幕の仕組みが変わっても、位置は読めるようにする
    const player = box as Player;
    const now = () => {
      if (!player.isSubtitlesOn()) return 'off';
      const t = player.getOption('captions', 'track') as Track | undefined;
      return t?.vss_id ? t.vss_id + (t.translationLanguage ? `>${t.translationLanguage.languageCode}` : '') : null;
    };
    const look = () => { try { return w.shiryoLibrary!.now(); } catch { return null; } };
    if (!w.shiryoLibrary) {
      w.shiryoLibrary = { youtubeId, before: null, picked: false, now };
      const clear = () => { Object.assign(w.shiryoLibrary!, { before: null, picked: false }); };
      // YouTubeが自分で変えた字幕まで覚えないよう、字幕を変えられる操作の直前の様子と比べる
      const touch = (e: Event) => {
        const el = e.target as Element, k = e as KeyboardEvent, mine = w.shiryoLibrary!;
        const key = k.code === 'KeyC' && !k.ctrlKey && !k.metaKey && !k.altKey && !el.closest?.('input, textarea, [contenteditable]');
        if (!key && !el.closest?.('.ytp-subtitles-button, .ytp-settings-menu')) return;
        const was = look();
        if (mine.before !== null && was !== null && was !== mine.before) mine.picked = true;
        mine.before = was;
      };
      document.addEventListener('pointerdown', touch, true);
      document.addEventListener('keydown', touch, true);
      document.addEventListener('yt-navigate-start', clear);
    }
    const mine = w.shiryoLibrary;
    if (mine.youtubeId !== youtubeId) Object.assign(mine, { youtubeId, before: null, picked: false });
    mine.now = now;
    if (want === 'off') {
      if (player.isSubtitlesOn()) player.toggleSubtitles();
    } else if (want) {
      const [id, to] = want.split('>');
      // 印だけを渡すと、同じ言語の手書きの字幕が優先される。自動生成も入った一覧から取って渡す
      const track = (player.getOption('captions', 'tracklist', { includeAsr: true }) as Track[] | undefined)?.find(t => t.vss_id === id);
      const languages = player.getOption('captions', 'translationLanguages') as Track['translationLanguage'][] | undefined;
      if (track) {
        if (!player.isSubtitlesOn()) player.toggleSubtitlesOn();
        const { translationLanguage: _, ...plain } = track;
        player.setOption('captions', 'track', to ? { ...plain, translationLanguage: languages?.find(l => l?.languageCode === to) ?? { languageCode: to, languageName: to } } : plain);
      }
    }
    captions = now();
    if (want) Object.assign(mine, { before: null, picked: false });
    else picked = captions !== null && (mine.picked || (mine.before !== null && captions !== mine.before));
  } catch { /* 字幕だけをあきらめる */ }
  // 見終えるとすぐ次の動画へ移ることがあるので、残り1秒からは見終えたとする
  return { time: video.currentTime, playing: !video.paused, ended: video.ended || video.duration - video.currentTime < 1, captions, picked, loop: readLoop() };
}
/** ページの中で動く。パネルが閉じたら、止めるボタンがなくなるので、ループをやめる */
function endWithPanel() {
  const w = window as unknown as { shiryoPanel?: boolean };
  if (w.shiryoPanel) return;
  w.shiryoPanel = true;
  chrome.runtime.connect().onDisconnect.addListener(() => {
    w.shiryoPanel = false;
    for (const el of document.querySelectorAll<HTMLElement>('[data-shiryo-loop]')) delete el.dataset.shiryoLoop;
  });
}
const run = async (tabId: number, youtubeId: string, move: Move | null = null, want: string | null = null) => {
  try {
    // 字幕の仕組みは、ページ自身の世界からしか使えない
    return (await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: inPage, args: [youtubeId, move, want] }))[0]?.result ?? null;
  } catch { return null; } // ページの読み込み中
};

export const youtubeTab = {
  async read(): Promise<Watching | null> {
    const tab = await current();
    return tab && {
      youtubeId: tab.youtubeId, title: tab.title.replace(/^\(\d+\+?\) /, '').replace(/ - YouTube$/, ''),
      ...await run(tab.tabId, tab.youtubeId) ?? { time: null, playing: false, ended: false, captions: null, picked: false, loop: null },
    };
  },
  async seek(youtubeId: string, sec: number): Promise<void> {
    const tab = await current();
    if (tab) await run(tab.tabId, youtubeId, { sec });
  },
  /** 今の位置から動かす。負なら戻る。続けて押してもずれないよう、位置はページの中で読む */
  async skip(youtubeId: string, by: number): Promise<void> {
    const tab = await current();
    if (tab) await run(tab.tabId, youtubeId, { by });
  },
  /** 押すたびに、区間を覚え始める、覚えた区間を繰り返す、やめて区間の終わりから続ける、と進む */
  async loop(youtubeId: string): Promise<void> {
    const tab = await current();
    if (!tab) return;
    await run(tab.tabId, youtubeId, { loop: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.tabId }, func: endWithPanel, args: [] }).catch(() => {});
  },
  async setCaptions(youtubeId: string, captions: string): Promise<void> {
    const tab = await current();
    if (tab) await run(tab.tabId, youtubeId, null, captions);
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

/** 整理ページのURLに付けると、設定を開いた状態で始まる */
export const SETTINGS = '#settings';

/**
 * 見ているタブのまま整理ページへ移る。タブは増やさない。
 * YouTubeのほかを見ていて、整理ページがすでに開いていれば、そのタブへ移る
 */
async function showLibrary(here: chrome.tabs.Tab, hash = ''): Promise<void> {
  const url = chrome.runtime.getURL('library.html');
  if (here.url?.startsWith(url)) return;
  const [open] = here.url?.startsWith('https://www.youtube.com/') ? [] : await chrome.tabs.query({ url: `${url}*` });
  if (open) {
    await chrome.tabs.update(open.id!, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
  } else await chrome.tabs.update(here.id!, { url: url + hash });
}

/** 横のパネルから整理ページへ移る。整理ページが狭くならないよう、パネルは閉じる。settingsなら設定も開く */
export async function openLibraryPage(settings = false): Promise<void> {
  const [here] = await chrome.tabs.query({ active: true, currentWindow: true });
  await showLibrary(here!, settings ? SETTINGS : '');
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
