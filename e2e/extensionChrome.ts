import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';

export type Chrome = { context: BrowserContext; cdp: CDPSession; id: string };
export const vid = (n: number) => String(n).padStart(11, 'v');
// 本物のYouTubeの代わり
const watch = `<title>模擬の動画 - YouTube</title><div id="movie_player"><video></video></div>
<script>const v = document.querySelector('video'); v.currentTime = 75;</script>`;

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

/** 設定の画面からキーを入れる。値はテスト用で、本物ではない */
export const FAKE_KEY = 'test-key-for-the-fake-api-0001';
export async function enterKey(c: Chrome) {
  const page = await c.context.newPage();
  await page.goto(libraryUrl(c));
  await page.getByRole('button', { name: 'APIキーを設定する' }).click();
  await page.getByLabel('APIキー').fill(FAKE_KEY);
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByText('設定済み')).toBeVisible();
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

/** 開いている横のパネルにつなぐ */
export async function attachPanel(cdp: CDPSession) {
  const targets = async (type: string) => (await cdp.send('Target.getTargets', { filter: [{ type }] })).targetInfos;
  const find = async () => (await targets('page')).find(t => t.url.endsWith('/panel.html'))?.targetId;
  await expect.poll(find).toBeTruthy();
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: (await find())!, flatten: false });
  let last = 0;
  const waiting = new Map<number, (r: any) => void>();
  cdp.on('Target.receivedMessageFromTarget', e => {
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
    time: () => run(`document.querySelector('.compose .time')?.value`) as Promise<string>,
    noteText: () => run(`document.querySelector('.note textarea')?.value`) as Promise<string>,
    memo: () => run(`document.querySelector('.compose textarea').value`) as Promise<string>,
    click: (name: string) => run(`[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(name)}).click()`),
    write: async (text: string) => { await run(`document.querySelector('.compose textarea').focus()`); await send('Input.insertText', { text }); },
    note: async (text: string) => { await run(`document.querySelector('.note textarea').focus()`); await send('Input.insertText', { text }); },
    /** 画像を貼る。図の代わりに、色を塗った絵を使う */
    paste: () => run(`(async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), g = c.getContext('2d');
      g.fillStyle = '#7fae6a'; g.fillRect(0, 0, 640, 360);
      const data = new DataTransfer();
      data.items.add(new File([await new Promise(ok => c.toBlob(ok))], 'a.png', { type: 'image/png' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    })()`),
    /** 書き込みの画面に、斜めの線を引く */
    draw: async () => {
      const r = await run(`(({ x, y, width, height }) => ({ x, y, width, height }))(document.querySelector('.canvas').getBoundingClientRect())`);
      const mouse = (type: string, at: number) => send('Input.dispatchMouseEvent', { type, button: 'left', buttons: 1, clickCount: 1, x: r.x + r.width * at, y: r.y + r.height * at });
      await mouse('mousePressed', 0.2); await mouse('mouseMoved', 0.5); await mouse('mouseMoved', 0.8); await mouse('mouseReleased', 0.8);
    },
    count: (selector: string) => run(`document.querySelectorAll(${JSON.stringify(selector)}).length`) as Promise<number>,
    isOpen: async () => !!await find(),
    overflow: () => run('document.documentElement.scrollWidth - document.documentElement.clientWidth') as Promise<number>,
    shoot: async (file: string) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
  };
}
