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
  let tabs: { id: number; url: string; windowId: number }[], log: unknown[];
  beforeEach(() => {
    tabs = []; log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    Object.assign(chrome, {
      tabs: { query: async () => tabs, create: note('create'), update: note('update') },
      windows: { getCurrent: async () => ({ id: 1 }), update: note('window') }, sidePanel: { open: note('panel') },
    });
    document.querySelector('video')!.play = vi.fn().mockResolvedValue(undefined);
  });
  const time = () => document.querySelector('video')!.currentTime;

  test('開いているタブがなければ、パネルを出し、その位置で新しく開く', async () => {
    tabs = [{ id: 3, url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', windowId: 1 }];
    await openVideo(ID, 75.9);
    expect(log).toEqual([['panel', { windowId: 1 }], ['create', { url: `https://www.youtube.com/watch?v=${ID}&t=75s` }]]);
  });
  test('開いているタブがあれば、新しく開かずその場面へ移る', async () => {
    tabs = [{ id: 7, url: watch, windowId: 2 }];
    await openVideo(ID, 12);
    expect(log).toEqual([['panel', { windowId: 2 }], ['update', 7, { active: true }], ['window', 2, { focused: true }]]);
    expect(time()).toBe(12);
  });
  test('続きから見るときは、開いているタブの今の位置を動かさない', async () => {
    tabs = [{ id: 7, url: watch, windowId: 1 }];
    await openVideo(ID, 0, true);
    expect(log).toContainEqual(['update', 7, { active: true }]);
    expect(time()).toBe(75.5);
  });
  test('開いているタブで動かせなければ、その位置で読み込み直す', async () => {
    tabs = [{ id: 7, url: watch, windowId: 1 }];
    (chrome.scripting as any).executeScript = async () => { throw new Error(); };
    await openVideo(ID, 12);
    expect(log.at(-1)).toEqual(['update', 7, { url: `https://www.youtube.com/watch?v=${ID}&t=12s` }]);
  });
  test('パネルを出せなくても、動画は開く', async () => {
    chrome.sidePanel.open = async () => { throw new Error(); };
    await openVideo(ID, 0);
    expect(log).toEqual([['create', { url: `https://www.youtube.com/watch?v=${ID}` }]]);
  });
});

describe('整理ページを開く', () => {
  const url = 'chrome-extension://x/library.html';
  let tabs: { id: number; windowId: number }[], log: string[];
  beforeEach(() => {
    tabs = []; log = [];
    const note = (name: string) => async () => { log.push(name); return {}; };
    Object.assign(chrome, { runtime: { getURL: () => url }, windows: { update: note('window') },
      tabs: { query: async () => tabs, create: note('create'), update: note('update') } });
    vi.spyOn(window, 'close').mockImplementation(() => { log.push('close'); });
  });
  afterEach(() => vi.restoreAllMocks());

  test('新しく開いたら、横のパネルを閉じる', async () => { await openLibraryPage(); expect(log).toEqual(['create', 'close']); });
  test('開いているページへ移っても、横のパネルを閉じる', async () => {
    tabs = [{ id: 1, windowId: 1 }]; await openLibraryPage(); expect(log).toEqual(['update', 'window', 'close']);
  });
  test('保存できていない内容があれば、横のパネルを残す', async () => { await openLibraryPage(false); expect(log).toEqual(['create']); });
  test('開けなければ、横のパネルを残す', async () => {
    chrome.tabs.create = async () => { throw new Error('x'); };
    await expect(openLibraryPage()).rejects.toThrow(); expect(log).toEqual([]);
  });
});
