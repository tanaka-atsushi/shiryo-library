// @vitest-environment jsdom
import { onIconPressed, openLibraryPage, openLink, openPicture, openVideo, pressIcon, youtubeIn } from './youtubeTab.ts';

const ID = 'M7lc1UVf-VE';
const youtubeTab = youtubeIn(7);
let tab: { id: number; url?: string; title?: string } | undefined;
const watch = `https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijklmnop&t=30s`;

beforeEach(() => {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  history.replaceState(null, '', `/watch?v=${ID}`);
  document.querySelector('video')!.currentTime = 75.5;
  tab = { id: 7, url: watch, title: '(3) 埋め込みの作り方 - YouTube' };
  vi.stubGlobal('chrome', {
    tabs: { get: async (id: number) => { if (tab?.id !== id) throw new Error('No tab'); return tab; } },
    scripting: { executeScript: async ({ func, args }: any) => [{ result: func(...args) }] },
  });
});
afterEach(() => vi.unstubAllGlobals());

test('開いている動画のID、題名、再生位置を読む', async () =>
  expect(await youtubeTab.read()).toEqual({ youtubeId: ID, title: '埋め込みの作り方', time: 75.5, playing: false, ended: false, captions: null, picked: false, loop: null }));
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
test('自分のタブだけを読み、タブが閉じられていたらnull', async () => {
  tab = { ...tab!, id: 8 }; expect(await youtubeTab.read()).toBeNull();
  expect(await youtubeIn(8).read()).toMatchObject({ youtubeId: ID });
});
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
test('今の位置から戻る、進む。止めていた動画は止めたままにし、続けて押した分も数える', async () => {
  const video = document.querySelector('video')!;
  video.play = vi.fn().mockResolvedValue(undefined);
  await youtubeTab.skip(ID, 5); await youtubeTab.skip(ID, 5); expect(video.currentTime).toBe(85.5);
  await youtubeTab.skip(ID, -10); expect(video.currentTime).toBe(75.5);
  await youtubeTab.skip(ID, -600); expect(video.currentTime).toBe(0);
  expect(video.play).not.toHaveBeenCalled();
});
test('別の動画に変わっていたら、位置を動かさない', async () => {
  await youtubeTab.seek('aaaaaaaaaaa', 12); await youtubeTab.skip('aaaaaaaaaaa', 5);
  expect(document.querySelector('video')!.currentTime).toBe(75.5);
});

describe('ループ', () => {
  let video: HTMLVideoElement, closePanel: () => void;
  let listen: (port: unknown) => void; // ページに一度だけ置かれ、残る
  const at = (sec: number) => { video.currentTime = sec; video.dispatchEvent(new Event('timeupdate')); return video.currentTime; };
  const loop = async () => (await youtubeTab.read())!.loop;
  beforeEach(() => {
    video = document.querySelector('video')!; video.play = vi.fn().mockResolvedValue(undefined);
    Object.assign(chrome, { runtime: { onConnect: { addListener: (fn: typeof listen) => { listen = fn; } } } });
    Object.assign(chrome.tabs, { connect: (id: number) => { expect(id).toBe(7); listen({ onDisconnect: { addListener: (fn: () => void) => { closePanel = fn; } } }); } });
  });
  afterEach(() => closePanel?.());
  test('1回目で覚え始め、2回目で始めから繰り返し、3回目で区間の終わりから続ける', async () => {
    at(10); await youtubeTab.loop(ID); expect(await loop()).toEqual({ from: 10, to: null }); expect(at(200)).toBe(200);
    at(20); await youtubeTab.loop(ID);
    expect(await loop()).toEqual({ from: 10, to: 20 }); expect(video.currentTime).toBe(10); expect(video.play).toHaveBeenCalledTimes(1);
    expect(at(19)).toBe(19); expect(at(20.1)).toBe(10); expect(at(3)).toBe(10); expect(at(500)).toBe(10);
    at(15); await youtubeTab.loop(ID);
    expect(await loop()).toBeNull(); expect(video.currentTime).toBe(20); expect(video.play).toHaveBeenCalledTimes(2); expect(at(30)).toBe(30);
  });
  test('終わりを過ぎてから知らせが来るのを待たず、終わりの時刻に戻す', async () => {
    vi.useFakeTimers();
    try {
      at(10); await youtubeTab.loop(ID); at(20); await youtubeTab.loop(ID);
      Object.defineProperty(video, 'paused', { value: false, configurable: true });
      at(19.8); video.currentTime = 20; vi.advanceTimersByTime(210); expect(video.currentTime).toBe(10);
    } finally { vi.useRealTimers(); }
  });
  test('覚えている間に前へ戻って押すと、2つの時刻の間を繰り返す。1秒より短ければ、まだ繰り返さない', async () => {
    at(30); await youtubeTab.loop(ID); at(30.4); await youtubeTab.loop(ID); expect(await loop()).toEqual({ from: 30, to: null });
    at(12); await youtubeTab.loop(ID); expect(await loop()).toEqual({ from: 12, to: 30 });
  });
  test('線やメモから区間の外の場面へ移ると、ループをやめる。区間の中なら続ける', async () => {
    at(10); await youtubeTab.loop(ID); at(20); await youtubeTab.loop(ID);
    await youtubeTab.seek(ID, 15); expect(await loop()).toEqual({ from: 10, to: 20 });
    await youtubeTab.seek(ID, 60); expect(await loop()).toBeNull(); expect(at(61)).toBe(61);
  });
  test('広告の位置では戻さず、別の動画へ移ったら忘れる', async () => {
    at(10); await youtubeTab.loop(ID); at(20); await youtubeTab.loop(ID);
    const box = document.querySelector('#movie_player')!;
    box.classList.add('ad-showing'); expect(at(2)).toBe(2); box.classList.remove('ad-showing');
    history.replaceState(null, '', '/watch?v=aaaaaaaaaaa'); expect(at(50)).toBe(50);
    history.replaceState(null, '', `/watch?v=${ID}`); expect(await loop()).toBeNull();
  });
  test('パネルが閉じたら、止めるボタンがないので、ループをやめる', async () => {
    at(10); await youtubeTab.loop(ID); at(20); await youtubeTab.loop(ID);
    closePanel(); expect(await loop()).toBeNull(); expect(at(50)).toBe(50);
  });
});

describe('字幕', () => {
  type Track = { vss_id: string; languageCode: string; kind: string; translationLanguage?: { languageCode: string; languageName: string } };
  const en: Track = { vss_id: '.en.x', languageCode: 'en', kind: '' }, auto: Track = { vss_id: 'a.en', languageCode: 'en', kind: 'asr' };
  let on: boolean, track: Track;
  /** 本物で確かめた動きをまねる。一覧から取ったものを渡さないと、自動生成の字幕は選べない */
  const player = {
    isSubtitlesOn: () => on, toggleSubtitles: () => { on = !on; }, toggleSubtitlesOn: () => { on = true; },
    getOption: (_: string, name: string, o?: { includeAsr?: boolean }) =>
      name === 'track' ? (on ? track : {}) : name === 'tracklist' ? (o?.includeAsr ? [en, auto] : [en]) : [{ languageCode: 'ja', languageName: '日本語' }],
    setOption: (_: string, _name: string, t: Track) => { track = t; },
  };
  const read = async () => { const r = (await youtubeTab.read())!; return [r.captions, r.picked]; };
  const button = () => document.querySelector('.ytp-subtitles-button')!;
  const press = (change: () => void, el: Element = button()) => { el.dispatchEvent(new Event('pointerdown', { bubbles: true })); change(); };
  beforeEach(() => {
    on = false; track = en;
    document.dispatchEvent(new Event('yt-navigate-start'));
    document.body.innerHTML = '<div id="movie_player"><video></video><button class="ytp-subtitles-button"></button><div class="ytp-settings-menu"><i></i></div></div><p></p><input>';
    Object.assign(document.querySelector('#movie_player')!, player);
  });
  test('オフ、言語、自動翻訳を読む', async () => {
    expect(await read()).toEqual(['off', false]);
    on = true; expect(await read()).toEqual(['.en.x', false]);
    track = { ...auto, translationLanguage: { languageCode: 'ja', languageName: '日本語' } }; expect(await read()).toEqual(['a.en>ja', false]);
  });
  test('字幕のボタンやメニュー、Cキーで変えたときだけ、利用者が変えたとみなす', async () => {
    await read(); on = true; expect(await read()).toEqual(['.en.x', false]); // YouTubeが自分で変えた
    press(() => {}, document.querySelector('p')!); on = false; expect(await read()).toEqual(['off', false]);
    press(() => {}); expect(await read()).toEqual(['off', false]); // 押しても変わっていない
    press(() => { on = true; }); expect(await read()).toEqual(['.en.x', true]);
    document.dispatchEvent(new Event('yt-navigate-start')); expect(await read()).toEqual(['.en.x', false]); // 次の動画
    press(() => { track = auto; }, document.querySelector('.ytp-settings-menu i')!); expect(await read()).toEqual(['a.en', true]);
    document.dispatchEvent(new Event('yt-navigate-start')); await read();
    const key = (el: Element, o: object) => { el.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true, ...o })); on = !on; };
    key(document.querySelector('input')!, {}); expect((await read())[1]).toBe(false);
    key(document.querySelector('p')!, { ctrlKey: true }); expect((await read())[1]).toBe(false);
    key(document.querySelector('p')!, {}); expect((await read())[1]).toBe(true);
  });
  test('読む前に続けて押しても、変えたことを見落とさない', async () => {
    await read(); press(() => { on = true; }); press(() => {}, document.querySelector('.ytp-settings-menu')!);
    expect(await read()).toEqual(['.en.x', true]);
  });
  test('覚えた字幕に戻す。手書きと自動生成を取り違えず、戻したことを利用者の操作とみなさない', async () => {
    await read(); press(() => {});
    for (const want of ['a.en', 'a.en>ja', '.en.x', 'off', '.en.x>ja']) {
      await youtubeTab.setCaptions(ID, want); expect(await read()).toEqual([want, false]);
    }
    expect(track.translationLanguage).toEqual({ languageCode: 'ja', languageName: '日本語' });
  });
  test('覚えた字幕がもうなければ、今の字幕に触らない', async () => {
    await youtubeTab.setCaptions(ID, '.fr'); expect(await read()).toEqual(['off', false]);
  });
  test('別の動画に変わっていたら、字幕を変えない', async () => {
    await youtubeTab.setCaptions('aaaaaaaaaaa', '.en.x'); expect(await read()).toEqual(['off', false]);
  });
  test('字幕の仕組みが変わって読めなくても、再生位置は読める', async () => {
    Object.assign(document.querySelector('#movie_player')!, { isSubtitlesOn: () => { throw new Error(); } });
    document.querySelector('video')!.currentTime = 9;
    expect(await youtubeTab.read()).toMatchObject({ time: 9, captions: null, picked: false });
  });
});

describe('整理ページから動画を開く', () => {
  let log: unknown[];
  beforeEach(() => {
    log = [];
    const note = (name: string) => async (...a: unknown[]) => { log.push([name, ...a]); return {}; };
    Object.assign(chrome, {
      tabs: { getCurrent: async () => ({ id: 3, windowId: 1 }), create: note('create'), update: note('update') }, sidePanel: { setOptions: note('options'), open: note('panel') },
    });
  });

  test('パネルを出し、整理ページのタブのまま、その位置で開く', async () => {
    await openVideo(ID, 75.9);
    expect(log).toEqual([['options', { tabId: 3, path: 'panel.html?tab=3', enabled: true }], ['panel', { tabId: 3 }], ['update', 3, { url: `https://www.youtube.com/watch?v=${ID}&t=75s` }]]);
  });
  test('パネルを出せなくても、動画は開く', async () => {
    chrome.sidePanel.open = async () => { throw new Error(); };
    await openVideo(ID, 0);
    expect(log.at(-1)).toEqual(['update', 3, { url: `https://www.youtube.com/watch?v=${ID}` }]);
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
      tabs: { get: async (id: number) => id === here.id ? here : null, query: async () => library, create: note('create'), update: note('update') } });
    vi.spyOn(window, 'close').mockImplementation(() => { log.push('close'); });
  });
  afterEach(() => vi.restoreAllMocks());

  test('YouTubeを見ているタブのまま移り、横のパネルを閉じる', async () => {
    library = [{ id: 1, windowId: 2 }]; // ほかで開いていても、見ているタブで移る
    await openLibraryPage(here.id); expect(log).toEqual([['update', 7, { url }], 'close']);
  });
  test('整理ページを見ているなら、読み直さずに横のパネルを閉じる', async () => {
    here = { id: 1, windowId: 1, url }; library = [here];
    await openLibraryPage(here.id); expect(log).toEqual(['close']);
  });
  test('ほかのサイトを見ているときも、新しいタブを増やさない', async () => {
    here = { id: 7, windowId: 1 };
    await openLibraryPage(here.id); expect(log).toEqual([['update', 7, { url }], 'close']);
  });
  test('ほかのサイトを見ていて、整理ページが開いていれば、そこへ移る', async () => {
    here = { id: 7, windowId: 1 }; library = [{ id: 1, windowId: 2 }];
    await openLibraryPage(here.id); expect(log).toEqual([['update', 1, { active: true }], ['window', 2, { focused: true }], 'close']);
  });
  test('開けなければ、横のパネルを残す', async () => {
    chrome.tabs.update = async () => { throw new Error('x'); };
    await expect(openLibraryPage(here.id)).rejects.toThrow(); expect(log).toEqual([]);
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
    Object.assign(chrome, { runtime: { getURL: () => url, sendMessage: note('tell'), onMessage }, windows: { update: note('window') },
      tabs: { query: async () => library, update: note('update') }, sidePanel: { setOptions: note('options'), open: note('open') } });
  });
  const press = (at?: string) => pressIcon({ id: 7, windowId: 1, url: at });
  const tell = ['tell', { iconPressed: 7 }], show = [['options', { tabId: 7, path: 'panel.html?tab=7', enabled: true }], ['open', { tabId: 7 }]];

  test.each([['動画', watch], ['ショート動画', `https://www.youtube.com/shorts/${ID}`]])('%sなら、そのタブだけに横のパネルを出す', async (_name, at) => {
    await press(at); expect(log).toEqual([tell, ...show]);
  });
  test('パネルは、待たずにすぐ開く。待つと、Chromeに断られる', () => { press(watch); expect(log).toContainEqual(['open', { tabId: 7 }]); });
  test('開いているパネルがなくて知らせが届かなくても、続ける', async () => {
    chrome.runtime.sendMessage = async () => { throw new Error('Receiving end does not exist'); };
    await press(watch); expect(log).toEqual(show);
  });
  test.each([['YouTubeのホーム', 'https://www.youtube.com/'], ['チャンネル', 'https://www.youtube.com/@name'],
    ['再生リスト', 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop'], ['ほかのサイト', undefined]])(
    '%sなら、同じタブで整理ページを出す', async (_name, at) => { await press(at); expect(log).toEqual([tell, ['update', 7, { url }]]); });
  test('ほかのサイトを見ていて、整理ページが開いていれば、そこへ移る', async () => {
    library = [{ id: 1, windowId: 2 }]; await press();
    expect(log).toEqual([tell, ['update', 1, { active: true }], ['window', 2, { focused: true }]]);
  });
  test('整理ページで押しても、読み直さない', async () => { library = [{ id: 7, windowId: 1 }]; await press(url); expect(log).toEqual([tell]); });
  test('開いているパネルは、自分のタブで押されたときだけ知らせを受ける', () => {
    const pressed = vi.fn(), stop = onIconPressed(7, pressed);
    hear({ iconPressed: 8 }); hear({ other: 1 }); expect(pressed).not.toHaveBeenCalled();
    hear({ iconPressed: 7 }); expect(pressed).toHaveBeenCalledTimes(1);
    stop(); hear({ iconPressed: 7 }); expect(pressed).toHaveBeenCalledTimes(1);
  });
});

test('ノートのリンクは、同じタブのまま開く', async () => {
  const update = vi.fn(async () => ({})); Object.assign(chrome.tabs, { update });
  await openLink(7, 'https://example.com/a');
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
