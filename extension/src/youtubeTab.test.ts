// @vitest-environment jsdom
import { openLibraryPage, openVideo, youtubeTab } from './youtubeTab.ts';

const ID = 'M7lc1UVf-VE';
let tab: { id: number; url?: string; title?: string } | undefined;
const watch = `https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijklmnop&t=30s`;

beforeEach(() => {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  history.replaceState(null, '', `/watch?v=${ID}`);
  document.querySelector('video')!.currentTime = 75.5;
  tab = { id: 7, url: watch, title: '(3) 埋め込みの作り方 - YouTube' };
  vi.stubGlobal('chrome', {
    tabs: { query: async () => tab ? [tab] : [] },
    scripting: { executeScript: async ({ func, args }: any) => [{ result: func(...args) }] },
  });
});
afterEach(() => vi.unstubAllGlobals());

test('開いている動画のID、題名、再生位置を読む', async () =>
  expect(await youtubeTab.read()).toEqual({ youtubeId: ID, title: '埋め込みの作り方', time: 75.5 }));
test.each([['動画でないYouTubeのページ', 'https://www.youtube.com/@name'], ['ほかのサイト', undefined],
  ['ホーム', 'https://www.youtube.com/'], ['再生リスト', 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop']])(
  '%sではnull', async (_name, url) => { tab = { id: 7, url }; expect(await youtubeTab.read()).toBeNull(); });
test('広告中の位置は使わない', async () => {
  document.querySelector('#movie_player')!.classList.add('ad-showing');
  expect((await youtubeTab.read())!.time).toBeNull();
});
test('次の動画へ移る途中で、前の動画の位置を使わない', async () => {
  history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
  expect((await youtubeTab.read())!.time).toBeNull();
});
test('URLが先に変わり、プレイヤーが前の動画のままなら、位置を使わない', async () => {
  // 本物では、移った直後の約0.5秒がこの状態だった
  document.body.innerHTML = '<ytd-watch-flexy video-id="aaaaaaaaaaa"><div id="movie_player"><video></video></div></ytd-watch-flexy>';
  expect((await youtubeTab.read())!.time).toBeNull();
  document.querySelector('ytd-watch-flexy')!.setAttribute('video-id', ID);
  expect((await youtubeTab.read())!.time).toBe(0);
});
test('ショート動画も読む', async () => {
  document.body.innerHTML = '<div id="movie_player"><video></video></div><div id="shorts-player"><video></video></div>';
  history.replaceState(null, '', `/shorts/${ID}`);
  document.querySelectorAll('video')[1].currentTime = 4;
  tab = { id: 7, url: `https://www.youtube.com/shorts/${ID}`, title: 'x' };
  expect(await youtubeTab.read()).toMatchObject({ youtubeId: ID, time: 4 });
});
test('ページをまだ読めなくても、動画のIDは分かる', async () => {
  (chrome.scripting as any).executeScript = async () => { throw new Error(); };
  expect(await youtubeTab.read()).toMatchObject({ youtubeId: ID, time: null });
});
test('メモの場面へ移って再生する', async () => {
  const video = document.querySelector('video')!;
  video.play = vi.fn().mockResolvedValue(undefined);
  await youtubeTab.seek(ID, 12);
  expect(video.currentTime).toBe(12); expect(video.play).toHaveBeenCalled();
});
test('別の動画に変わっていたら、位置を動かさない', async () => {
  await youtubeTab.seek('aaaaaaaaaaa', 12);
  expect(document.querySelector('video')!.currentTime).toBe(75.5);
});

describe('整理ページから動画を開く', () => {
  let log: unknown[];
  beforeEach(() => {
    log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    Object.assign(chrome, {
      tabs: { getCurrent: async () => ({ id: 3, windowId: 1 }), create: note('create'), update: note('update') }, sidePanel: { open: note('panel') },
    });
  });

  test('パネルを出し、整理ページのタブのまま、その位置で開く', async () => {
    await openVideo(ID, 75.9);
    expect(log).toEqual([['panel', { windowId: 1 }], ['update', 3, { url: `https://www.youtube.com/watch?v=${ID}&t=75s` }]]);
  });
  test('パネルを出せなくても、動画は開く', async () => {
    chrome.sidePanel.open = async () => { throw new Error(); };
    await openVideo(ID, 0);
    expect(log).toEqual([['update', 3, { url: `https://www.youtube.com/watch?v=${ID}` }]]);
  });
});

describe('整理ページを開く', () => {
  const url = 'chrome-extension://x/library.html';
  type Tab = { id: number; windowId: number; url?: string };
  let here: Tab, library: Tab[], log: unknown[];
  beforeEach(() => {
    here = { id: 7, windowId: 1, url: watch }; library = []; log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    Object.assign(chrome, { runtime: { getURL: () => url }, windows: { update: note('window') },
      tabs: { query: async (q: { active?: boolean }) => q.active ? [here] : library, create: note('create'), update: note('update') } });
    vi.spyOn(window, 'close').mockImplementation(() => { log.push('close'); });
  });
  afterEach(() => vi.restoreAllMocks());

  test('YouTubeを見ているタブのまま移り、横のパネルを閉じる', async () => {
    library = [{ id: 1, windowId: 2 }]; // ほかで開いていても、見ているタブで移る
    await openLibraryPage(); expect(log).toEqual([['update', 7, { url }], 'close']);
  });
  test('整理ページを見ているなら、読み直さずに横のパネルを閉じる', async () => {
    here = { id: 1, windowId: 1, url }; library = [here];
    await openLibraryPage(); expect(log).toEqual(['close']);
  });
  test('ほかのサイトを見ているときも、新しいタブを増やさない', async () => {
    here = { id: 7, windowId: 1 };
    await openLibraryPage(); expect(log).toEqual([['update', 7, { url }], 'close']);
  });
  test('ほかのサイトを見ていて、整理ページが開いていれば、そこへ移る', async () => {
    here = { id: 7, windowId: 1 }; library = [{ id: 1, windowId: 2 }];
    await openLibraryPage(); expect(log).toEqual([['update', 1, { active: true }], ['window', 2, { focused: true }], 'close']);
  });
  test('開けなければ、横のパネルを残す', async () => {
    chrome.tabs.update = async () => { throw new Error('x'); };
    await expect(openLibraryPage()).rejects.toThrow(); expect(log).toEqual([]);
  });
});
