import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const FOLDER = mkdtempSync(path.join(tmpdir(), 'ytlib-extension-'));
const id = (n: number) => String(n).padStart(11, 'v');
// 本物のYouTubeの代わり
const watch = `<title>模擬の動画 - YouTube</title><div id="movie_player"><video></video></div>
<script>const v = document.querySelector('video'); v.currentTime = 75;</script>`;

let context: BrowserContext, cdp: CDPSession, extension: string, youtube: Page;

test.beforeAll(({}, info) => {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'extension/vite.config.ts', '--logLevel', 'error'], {
    env: { ...process.env, EXTENSION_PORT: new URL(info.project.use.baseURL!).port, EXTENSION_OUT: FOLDER },
  });
});
test.beforeEach(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chrome', viewport: null, locale: 'ja-JP',
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--window-size=1300,850'],
  });
  await context.route(u => /^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1', r =>
    r.request().url().startsWith('https://www.youtube.com/watch') ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: watch }) : r.abort());
  cdp = await context.browser()!.newBrowserCDPSession();
  extension = (await cdp.send('Extensions.loadUnpacked' as any, { path: FOLDER }) as any).id;
  youtube = context.pages()[0];
});
test.afterEach(() => context.close());

/** ツールバーのボタンを押して横のパネルを開き、その中を操作する。パネルはPlaywrightのページに入らないので、直接つなぐ */
async function openPanel() {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await (globalThis as any).chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick)).toBe(true);
  const targets = async (type: string) => (await cdp.send('Target.getTargets', { filter: [{ type }] })).targetInfos;
  await cdp.send('Extensions.triggerAction' as any, { id: extension, targetId: (await targets('tab'))[0].targetId } as any);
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
    click: (name: string) => run(`[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(name)}).click()`),
    write: async (text: string) => { await run(`document.querySelector('.compose textarea').focus()`); await send('Input.insertText', { text }); },
    shoot: async (file: string) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
  };
}

test('横のパネルから追加と時刻メモができ、アプリにも残る', async ({ request }) => {
  await youtube.goto(`https://www.youtube.com/watch?v=${id(1)}`);
  const panel = await openPanel();
  await expect.poll(panel.text).toContain('まだアプリにない動画です');
  await panel.click('アプリに追加');
  await expect.poll(panel.text).toContain('動画その1');
  await expect.poll(panel.time).toBe('01:15');
  await panel.write('ここが要点');
  await panel.click('メモを追加');
  await expect.poll(panel.text).toContain('ここが要点');
  const [video] = await (await request.get('/api/videos')).json();
  const memos = await (await request.get(`/api/videos/${video.id}/memos`)).json();
  expect([video.youtubeId, memos.map((m: any) => [m.timeSec, m.body])]).toEqual([id(1), [[75, 'ここが要点']]]);
  mkdirSync('test-results', { recursive: true });
  await panel.shoot('test-results/panel.png');

  await youtube.evaluate(() => { document.querySelector('video')!.currentTime = 300; });
  await expect.poll(panel.time).toBe('05:00');
  await panel.click('01:15');
  await expect.poll(panel.time).toBe('01:15');
  expect(await youtube.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
});
test('タブを移ると、見ているタブに合わせて変わる', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${id(2)}`);
  const panel = await openPanel();
  await expect.poll(panel.text).toContain('模擬の動画');
  const other = await context.newPage();
  await expect.poll(panel.text).toContain('YouTubeで動画を開くと');
  await other.close();
  await expect.poll(panel.text).toContain('模擬の動画');
});
