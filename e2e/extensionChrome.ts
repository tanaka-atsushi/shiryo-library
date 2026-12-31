import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';

export type Chrome = { context: BrowserContext; cdp: CDPSession; id: string };
export const vid = (n: number) => String(n).padStart(11, 'v');
// 本物のYouTubeの代わり。字幕は、本物で確かめた動きをまねる。最後の選択をすべての動画で共通に覚え、開いた少し後に出す
const watch = `<title>模擬の動画 - YouTube</title><div id="movie_player"><video></video>
<button class="ytp-subtitles-button">字幕</button><div class="ytp-settings-menu"><button>英語</button><button>英語 (自動生成)</button><button>自動翻訳: 日本語</button></div></div>
<script>const v = document.querySelector('video'); v.currentTime = 75;
{
  const box = document.querySelector('#movie_player'), en = { vss_id: '.en.x', languageCode: 'en', kind: '' }, auto = { vss_id: 'a.en', languageCode: 'en', kind: 'asr' };
  const ja = { languageCode: 'ja', languageName: '日本語' }, last = JSON.parse(localStorage.cc ?? '{"on":false}');
  let on = false, track = en;
  const set = (o, t) => { on = o; track = t; localStorage.cc = JSON.stringify({ on, track }); };
  setTimeout(() => set(last.on, last.track ?? en), 300);
  Object.assign(box, {
    isSubtitlesOn: () => on, toggleSubtitles: () => set(!on, track), toggleSubtitlesOn: () => set(true, track),
    getOption: (_, name, o) => name === 'track' ? (on ? track : {}) : name === 'tracklist' ? (o?.includeAsr ? [en, auto] : [en]) : [ja],
    setOption: (_, name, t) => set(on, t),
  });
  const [first, asr, to] = box.querySelectorAll('.ytp-settings-menu button');
  box.querySelector('.ytp-subtitles-button').onclick = () => set(!on, track);
  first.onclick = () => set(true, en); asr.onclick = () => set(true, auto); to.onclick = () => set(true, { ...track, translationLanguage: ja });
}</script>`;

/** アドオンを入れたChromeを、使い捨てのプロフィールで起動する。profileを渡すと、同じプロフィールで起動し直せる。
 * ダウンロードは、普段はPlaywrightが使い捨ての場所で受け取る。realDownloadsなら、本物と同じ動きで、プロフィールに決めた場所へ保存する */
export async function launch(profile = '', realDownloads = false): Promise<Chrome> {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', viewport: null, locale: 'ja-JP',
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--window-size=1440,900',
      // 下のrouteは、アドオンが開いたタブの最初の読み込みには効かない。外部へは、名前を引く段階でつながらなくする
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
  });
  await context.route(u => /^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1', r =>
    r.request().url().startsWith('https://www.youtube.com/watch') ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: watch }) : r.abort());
  const cdp = await context.browser()!.newBrowserCDPSession();
  if (realDownloads) await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
  return { context, cdp, id: await install(cdp) };
}
const install = async (cdp: CDPSession): Promise<string> =>
  (await cdp.send('Extensions.loadUnpacked' as any, { path: process.env.E2E_EXTENSION }) as any).id;
/** アドオンを削除して、入れ直す。中の保存はすべて消える */
export async function reinstall({ cdp, id }: Chrome) {
  await cdp.send('Extensions.uninstall' as any, { id } as any);
  await install(cdp);
}
/** 利用者のダウンロード先に触れないよう、保存先を使い捨ての場所に決めたプロフィールを作る */
export function profileWithDownloads(): { profile: string; downloads: string } {
  const profile = mkdtempSync(path.join(tmpdir(), 'ytlib-profile-')), downloads = mkdtempSync(path.join(tmpdir(), 'ytlib-downloads-'));
  mkdirSync(path.join(profile, 'Default'));
  writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false }, savefile: { default_directory: downloads },
  }));
  return { profile, downloads };
}
export const libraryUrl = (c: Chrome) => `chrome-extension://${c.id}/library.html`;

/** 動画を1本入れた整理ページを開き、その学びノートを出す。YouTubeへは問い合わせない */
export async function openNote(c: Chrome): Promise<Page> {
  const page = await c.context.newPage();
  await page.goto(libraryUrl(c));
  await expect(page.getByText('まだ動画がありません')).toBeVisible();
  await page.evaluate(async youtubeId => {
    const db = await new Promise<IDBDatabase>((ok, ng) => { const r = indexedDB.open('library'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
    const tx = db.transaction('videos', 'readwrite');
    tx.objectStore('videos').put({ id: 1, youtubeId, sourceUrl: `https://www.youtube.com/watch?v=${youtubeId}`, status: 'unwatched',
      positionSec: 0, unavailable: false, createdAt: new Date().toISOString(), tags: [], hasNote: false, position: 1 });
    await new Promise<void>((ok, ng) => { tx.oncomplete = () => ok(); tx.onerror = () => ng(tx.error); });
    db.close();
  }, vid(1));
  await page.reload();
  await page.locator('.item .open').click();
  await expect(page.getByLabel('ノートの文章')).toBeVisible();
  return page;
}

/** 整理ページで選んでいる、最初に入れた動画に、横のパネルで書いたのと同じ形のメモを入れて、読み直す */
export async function putMemos(page: Page, ...memos: [timeSec: number | null, body: string][]) {
  await page.evaluate(async memos => {
    const db = await new Promise<IDBDatabase>((ok, ng) => { const r = indexedDB.open('library'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
    const tx = db.transaction('memos', 'readwrite'), at = new Date().toISOString();
    for (const [timeSec, body] of memos) tx.objectStore('memos').add({ videoId: 1, timeSec, body, createdAt: at, updatedAt: at });
    await new Promise<void>((ok, ng) => { tx.oncomplete = () => ok(); tx.onerror = () => ng(tx.error); });
    db.close();
  }, memos);
  await page.reload();
}

/** 整理ページを開いてログインする。許可の印はテスト用で、本物ではない */
export const FAKE_TOKEN = 'fake-token';
export async function logIn(c: Chrome) {
  const page = await c.context.newPage();
  await page.goto(libraryUrl(c));
  await page.getByRole('button', { name: 'Googleでログイン' }).click();
  await expect(page.getByText('Googleにログインすると')).toHaveCount(0);
  return page;
}

/** 見ているページで、ツールバーのアイコンを押す */
export async function pressIcon({ context, cdp, id }: Chrome, page: Page) {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await (globalThis as any).chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick)).toBe(false);
  const tabs = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos;
  await cdp.send('Extensions.triggerAction' as any, { id, targetId: tabs.find(t => t.url === page.url())!.targetId } as any);
}
/** アイコンで横のパネルを開き、その中を操作する。パネルはPlaywrightのページに入らないので、直接つなぐ */
export async function openPanel(chrome: Chrome, page: Page) {
  await pressIcon(chrome, page);
  return attachPanel(chrome.cdp);
}

/** 開いている横のパネル。ほかのタブに付いていて、隠れているものも入る */
export const panels = async (cdp: CDPSession) =>
  (await cdp.send('Target.getTargets', { filter: [{ type: 'page' }] })).targetInfos.filter(t => t.url.includes('/panel.html')).map(t => t.targetId);
const attached = new Set<string>();
/** 新しく開いた横のパネルにつなぐ */
export async function attachPanel(cdp: CDPSession) {
  const find = async () => (await panels(cdp)).find(id => !attached.has(id));
  await expect.poll(find).toBeTruthy();
  const targetId = (await find())!;
  attached.add(targetId);
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  let last = 0;
  const waiting = new Map<number, (r: any) => void>();
  cdp.on('Target.receivedMessageFromTarget', e => {
    if (e.sessionId !== sessionId) return;
    const m = JSON.parse(e.message);
    waiting.get(m.id)?.(m.result);
  });
  const send = (method: string, params: object = {}) => new Promise<any>(ok => {
    waiting.set(++last, ok);
    cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: last, method, params }) });
  });
  const run = async (expression: string) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })).result.value;
  return {
    text: () => run('document.body.innerText') as Promise<string>,
    /** 再生位置の印 */
    time: () => run(`document.querySelector('.playhead')?.ariaLabel.replace('再生位置 ', '')`) as Promise<string>,
    noteText: () => run(`document.querySelector('.rich')?.innerText`) as Promise<string>,
    memo: () => run(`document.querySelector('.compose').value`) as Promise<string>,
    click: (name: string) => run(`[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(name)}).click()`),
    write: async (text: string) => { await run(`document.querySelector('.compose').focus()`); await send('Input.insertText', { text }); },
    choose: (label: string, option: string) => run(`{ const s = document.querySelector('select[aria-label="${label}"]'); s.value = [...s.options].find(o => o.text === ${JSON.stringify(option)}).value; s.dispatchEvent(new Event('change', { bubbles: true })); }`),
    tag: async (text: string) => { await run(`document.querySelector('.tag-input').focus()`); await send('Input.insertText', { text }); },
    /** 少し戻る、進むの秒数を打ち直す */
    seconds: async (text: string) => { await run(`document.querySelector('.skip input').select()`); await send('Input.insertText', { text }); },
    focused: (selector: string) => run(`document.activeElement.matches(${JSON.stringify(selector)})`) as Promise<boolean>,
    /** 開いている窓の欄に打つ */
    name: async (text: string) => { await run(`document.querySelector('dialog input').focus()`); await send('Input.insertText', { text }); },
    enter: async () => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...type === 'keyDown' && { text: '\r' } }); },
    /** ノートの続きに書く */
    note: async (text: string) => { await run(`{ const e = document.querySelector('.rich'); e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); }`); await send('Input.insertText', { text }); },
    /** 画像を貼る。図の代わりに、色を塗った絵を使う */
    paste: () => run(`(async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), g = c.getContext('2d');
      g.fillStyle = '#7fae6a'; g.fillRect(0, 0, 640, 360);
      const data = new DataTransfer();
      data.items.add(new File([await new Promise(ok => c.toBlob(ok))], 'a.png', { type: 'image/png' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    })()`),
    /** 見えている所を、マウスで押す */
    press: async (selector: string) => {
      const at = await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...at });
    },
    /** 画面の中に見えていて、ほかのものに隠れていないか */
    reachable: (selector: string) => run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`) as Promise<boolean>,
    /** ほかのものに隠れているか、画面の外にあるか。押せない印でも調べられるよう、親で見る */
    covered: (selector: string) => run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(at && (e.contains(at) || e.parentElement.contains(at))); })()`) as Promise<boolean>,
    toBottom: () => run(`{ const p = document.querySelector('.panel'); p.scrollTop = p.scrollHeight; }`),
    key: async (key: string) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { ArrowUp: 38 }[key] }); },
    /** カーソルが、selectorの下端からどれだけ下にあるか */
    caretBelow: (selector: string) => run(`(() => { const s = getSelection(), r = s.getRangeAt(0), e = s.anchorNode, box = r.getClientRects()[0] ?? (e.nodeType === 1 ? e : e.parentElement).getBoundingClientRect(); return box.top - document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().bottom; })()`) as Promise<number>,
    count: (selector: string) => run(`document.querySelectorAll(${JSON.stringify(selector)}).length`) as Promise<number>,
    scrolled: () => run(`document.querySelector('.panel').scrollTop`) as Promise<number>,
    isOpen: async () => (await panels(cdp)).includes(targetId),
    visible: () => run(`document.visibilityState === 'visible'`) as Promise<boolean>,
    overflow: () => run('document.documentElement.scrollWidth - document.documentElement.clientWidth') as Promise<number>,
    shoot: async (file: string) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
  };
}
