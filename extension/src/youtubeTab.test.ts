// @vitest-environment jsdom
import { onIconPressed, openLibraryPage, openLink, openPicture, openVideo, pressIcon, youtubeTab } from './youtubeTab.ts';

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
  expect(await youtubeTab.read()).toEqual({ youtubeId: ID, title: '埋め込みの作り方', time: 75.5, playing: false, ended: false }));
test('再生中か、見終えたかを読む。次の動画へすぐ移っても逃さないよう、残り1秒からを見終えたとする', async () => {
  const video = document.querySelector('video')!;
  const set = (o: object) => { for (const [k, value] of Object.entries(o)) Object.defineProperty(video, k, { value, configurable: true }); };
  set({ paused: false, duration: 600, ended: false });
  expect(await youtubeTab.read()).toMatchObject({ playing: true, ended: false });
  video.currentTime = 599.5; expect(await youtubeTab.read()).toMatchObject({ ended: true });
  set({ duration: Infinity }); expect(await youtubeTab.read()).toMatchObject({ ended: false }); // 生放送
  document.querySelector('#movie_player')!.classList.add('ad-showing');
  expect(await youtubeTab.read()).toMatchObject({ playing: false, ended: false });
});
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

describe('ツールバーのアイコンを押す', () => {
  const url = 'chrome-extension://x/library.html';
  let library: { id: number; windowId: number }[], log: unknown[];
  let hear: (m: unknown) => void;
  beforeEach(() => {
    library = []; log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    const onMessage = { addListener: (fn: typeof hear) => { hear = fn; }, removeListener: () => { hear = () => {}; } };
    Object.assign(chrome, { runtime: { getURL: () => url, sendMessage: note('tell'), onMessage }, windows: { update: note('window'), getCurrent: async () => ({ id: 1 }) },
      tabs: { query: async () => library, update: note('update') }, sidePanel: { open: note('open') } });
  });
  const press = (at?: string) => pressIcon({ id: 7, windowId: 1, url: at });
  const tell = ['tell', { iconPressed: 1 }];

  test.each([['動画', watch], ['ショート動画', `https://www.youtube.com/shorts/${ID}`]])('%sなら、横のパネルを出す', async (_name, at) => {
    await press(at); expect(log).toEqual([tell, ['open', { windowId: 1 }]]);
  });
  test('パネルは、待たずにすぐ開く。待つと、Chromeに断られる', () => { press(watch); expect(log).toContainEqual(['open', { windowId: 1 }]); });
  test('開いているパネルがなくて知らせが届かなくても、続ける', async () => {
    chrome.runtime.sendMessage = async () => { throw new Error('Receiving end does not exist'); };
    await press(watch); expect(log).toEqual([['open', { windowId: 1 }]]);
  });
  test.each([['YouTubeのホーム', 'https://www.youtube.com/'], ['チャンネル', 'https://www.youtube.com/@name'],
    ['再生リスト', 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop'], ['ほかのサイト', undefined]])(
    '%sなら、同じタブで整理ページを出す', async (_name, at) => { await press(at); expect(log).toEqual([tell, ['update', 7, { url }]]); });
  test('ほかのサイトを見ていて、整理ページが開いていれば、そこへ移る', async () => {
    library = [{ id: 1, windowId: 2 }]; await press();
    expect(log).toEqual([tell, ['update', 1, { active: true }], ['window', 2, { focused: true }]]);
  });
  test('整理ページで押しても、読み直さない', async () => { library = [{ id: 7, windowId: 1 }]; await press(url); expect(log).toEqual([tell]); });
  test('開いているパネルは、自分のウィンドウで押されたときだけ知らせを受ける', async () => {
    const pressed = vi.fn(), stop = onIconPressed(pressed);
    hear({ iconPressed: 2 }); hear({ other: 1 }); await Promise.resolve(); await Promise.resolve(); expect(pressed).not.toHaveBeenCalled();
    hear({ iconPressed: 1 }); await vi.waitFor(() => expect(pressed).toHaveBeenCalledTimes(1));
    stop(); hear({ iconPressed: 1 }); await Promise.resolve(); await Promise.resolve(); expect(pressed).toHaveBeenCalledTimes(1);
  });
});

test('ノートのリンクは、見ているタブのまま開く', async () => {
  const update = vi.fn(async () => ({})); Object.assign(chrome.tabs, { update });
  await openLink('https://example.com/a');
  expect(update).toHaveBeenCalledExactlyOnceWith(7, { url: 'https://example.com/a' });
});

describe('ノートの画像を別の窓で開く', () => {
  const url = 'chrome-extension://x/picture.html', want = `${url}?video=5&file=a.png&nth=1`;
  let open: { id: number; windowId: number }[], log: unknown[];
  beforeEach(() => {
    open = []; log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    Object.assign(chrome, { runtime: { getURL: () => url }, windows: { update: note('window'), create: note('create') }, tabs: { query: async () => open, update: note('update') } });
    for (const [k, value] of Object.entries({ availWidth: 1000, availHeight: 800, availLeft: 0, availTop: 0 })) Object.defineProperty(screen, k, { value, configurable: true });
  });
  test('画面に収まる大きさの窓を1つ開く', async () => {
    await openPicture(5, 'a.png', 1);
    expect(log).toEqual([['create', { url: want, type: 'popup', width: 920, height: 736, left: 40, top: 32 }]]);
  });
  test('すでに開いていれば、その窓で開き、窓を増やさない', async () => {
    open = [{ id: 4, windowId: 6 }]; await openPicture(5, 'a.png', 1);
    expect(log).toEqual([['update', 4, { url: want }], ['window', 6, { focused: true }]]);
  });
});
