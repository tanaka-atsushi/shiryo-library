import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_KEY, attachPanel, enterKey, launch, putMemos, libraryUrl, vid, type Chrome } from './extensionChrome.ts';
import { paste } from './paste.ts';

let chrome: Chrome;
const open = async () => { const p = await chrome.context.newPage(); await p.goto(libraryUrl(chrome)); return p; };
const choose = (page: Page, n: number) => page.locator('.item', { hasText: new RegExp(`動画その${n}(?!\\d)`) }).locator('.open').click();
async function addVideo(page: Page, n: number) {
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await page.getByLabel('動画またはプレイリストのURL').fill(`https://youtu.be/${vid(n)}`);
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByText('追加1件')).toBeVisible();
}

test.describe('整理ページ', () => {
  test.beforeEach(async () => { chrome = await launch(); });
  test.afterEach(() => chrome.context.close());

  test('キーは設定済みとだけ出て、開き直しても見えない', async () => {
    const page = await enterKey(chrome);
    expect(await page.content()).not.toContain(FAKE_KEY);
    await page.screenshot({ path: 'test-results/ext-settings.png' });
    await page.reload();
    await expect(page.getByText('APIキーが未設定')).toHaveCount(0);
    await page.getByRole('button', { name: '設定', exact: true }).click();
    await expect(page.getByText('設定済み')).toBeVisible();
    expect(await page.content()).not.toContain(FAKE_KEY);
    await expect(page.getByLabel(/^APIキー/)).toHaveValue('');
  });

  test('Googleにログインすると、自分のプレイリストが出て、動画を選んで追加できる', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    // 本物のログインの窓は出さず、許可の印だけを模擬のものにする
    await page.evaluate(() => {
      let on = false;
      Object.assign((globalThis as any).chrome.identity, {
        getAuthToken: async (o: { interactive: boolean }) => { on ||= o.interactive; if (!on) throw new Error('OAuth2 not granted'); return { token: 'fake' }; },
        clearAllCachedAuthTokens: async () => { on = false; },
      });
    });
    await page.getByRole('button', { name: '自分のプレイリスト' }).click();
    await page.getByRole('button', { name: 'Googleでログイン' }).click();
    await expect(page.locator('.playlists li')).toHaveCount(4);
    await expect(page.locator('.playlists li').first()).toHaveText('統計の講義0本・非公開');
    await page.screenshot({ path: 'test-results/ext-playlists.png' });
    await page.getByRole('button', { name: '音楽理論' }).click();
    await expect(page.locator('.playlists input')).toHaveCount(49); // 50本のうち、1本は見られない
    await expect(page.getByText('見られない動画が1本')).toBeVisible();
    await page.getByLabel(/^動画その3見本/).check();
    await page.getByLabel(/^動画その1見本/).check();
    await page.screenshot({ path: 'test-results/ext-pick.png' });
    await page.getByRole('button', { name: '2本を追加' }).click();
    await expect(page.getByText('追加2件')).toBeVisible();
    await expect(page.locator('.item')).toHaveCount(2);
    await page.getByRole('button', { name: '自分のプレイリスト' }).click();
    await page.getByRole('button', { name: '高く評価した動画' }).click();
    await expect(page.getByLabel(/^動画その1見本.*登録済み/)).not.toBeChecked();
    await page.getByRole('button', { name: '続きを読み込む' }).click();
    await expect(page.locator('.playlists input')).toHaveCount(99);
    await page.getByRole('button', { name: 'すべて選ぶ' }).click();
    await expect(page.getByRole('button', { name: '97本を追加' })).toBeVisible();
    await page.getByRole('button', { name: '一覧へ戻る' }).click();
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await expect(page.getByRole('button', { name: 'Googleでログイン' })).toBeVisible();
    await page.screenshot({ path: 'test-results/ext-login.png' });
  });

  test('画像を貼って書き込んだノートが、読み直しても残る', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    await addVideo(page, 1);
    await choose(page, 1);
    await page.getByLabel('ノートの文章').pressSequentially('左右対称の分布');
    await paste(page);
    await expect(page.locator('.pic')).toBeVisible();
    await page.keyboard.type('正規分布の図');
    await page.locator('.pic').click();
    await page.waitForTimeout(450);
    const r = (await page.locator('.canvas').boundingBox())!;
    await page.mouse.move(r.x + r.width * 0.1, r.y + r.height * 0.2); await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.3, { steps: 8 }); await page.mouse.up();
    await page.getByRole('button', { name: '完了' }).click();
    await expect(page.getByText('保存しました')).toBeVisible();
    await page.reload();
    await choose(page, 1);
    await expect(page.getByLabel('ノートの文章')).toHaveText(/^左右対称の分布.*正規分布の図$/);
    await expect(page.locator('.pic .ink path')).toHaveCount(1);
    await expect.poll(() => page.locator('.pic img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
    await page.screenshot({ path: 'test-results/ext-library.png' });
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.screenshot({ path: 'test-results/ext-library-narrow.png' });
  });

  test('指とペンの操作でも描け、消しゴムで1本だけ消せて、画像でないファイルは断る', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    await addVideo(page, 1);
    await choose(page, 1);
    await page.getByLabel('画像のファイル').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('<html>') });
    await expect(page.getByRole('alert')).toContainText('画像を読み込めませんでした');
    await page.getByLabel('ノートの文章').focus();
    await paste(page);
    await page.locator('.pic').click();
    await page.waitForTimeout(450);
    const r = (await page.locator('.canvas').boundingBox())!;
    const at = (x: number, y: number) => ({ x: r.x + r.width * x, y: r.y + r.height * y });
    const cdp = await chrome.context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0.2, 0.2)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(0.2, 0.8)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.canvas path')).toHaveCount(1);
    const pen = { button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' } as const;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at(0.4, 0.8), ...pen });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(0.8, 0.8), ...pen });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at(0.8, 0.8), ...pen });
    await expect(page.locator('.canvas path')).toHaveCount(2);
    for (const d of await page.locator('.canvas path').evaluateAll(x => x.map(p => p.getAttribute('d')!))) expect(d).toContain('L');
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });

    await page.getByRole('button', { name: '消しゴム' }).click();
    await page.mouse.move(at(0.6, 0.6).x, at(0.6, 0.6).y); await page.mouse.down();
    await page.mouse.move(at(0.6, 0.95).x, at(0.6, 0.95).y, { steps: 8 }); await page.mouse.up();
    await expect(page.locator('.canvas path')).toHaveCount(1);
    await page.screenshot({ path: 'test-results/ext-ink.png' });
    await page.getByRole('button', { name: '完了' }).click();
    await expect(page.getByText('保存しました')).toBeVisible();
    await page.reload();
    await choose(page, 1);
    await expect(page.locator('.pic .ink path')).toHaveCount(1);
  });

  test('YouTubeで見ると、同じタブで動画と横のパネルが開き、書いた直後の文も残る。戻ると、選んでいた動画に帰る', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    await addVideo(page, 1);
    await choose(page, 1);
    await putMemos(page, [125, '実例']);
    await expect(page.locator('.mark')).toHaveCount(1);
    const tabs = chrome.context.pages().length;
    await page.getByLabel('ノートの文章').fill('最後の一行');
    await page.getByRole('button', { name: 'YouTubeで見る' }).click();
    await expect(page).toHaveURL(`https://www.youtube.com/watch?v=${vid(1)}`);
    expect(chrome.context.pages().length).toBe(tabs);
    const panel = await attachPanel(chrome.cdp);
    await expect.poll(() => panel.count('.mark')).toBe(1);
    expect(await panel.noteText()).toBe('最後の一行');

    // メモにだけある語で探し、見つけた場面を同じタブで開く。戻ると、検索した一覧に帰る
    await page.goBack();
    await page.getByRole('searchbox', { name: '検索' }).fill('ない語');
    await expect(page.locator('.item')).toHaveCount(0);
    await page.getByRole('searchbox', { name: '検索' }).fill('実例');
    const hit = page.getByRole('button', { name: /メモ 02:05.*実例/ });
    await expect(hit).toBeVisible();
    await page.screenshot({ path: 'test-results/ext-search.png' });
    await hit.click();
    await expect(page).toHaveURL(`https://www.youtube.com/watch?v=${vid(1)}&t=125s`);
    expect(chrome.context.pages().length).toBe(tabs);
    await page.goBack();
    await expect(hit).toBeVisible();
    await page.getByRole('searchbox', { name: '検索' }).fill('');
    await expect(page.getByLabel('ノートの文章')).toHaveText('最後の一行');
    await page.locator('.mark').click();
    await page.getByRole('button', { name: 'この場面を見る' }).click();
    await expect(page).toHaveURL(`https://www.youtube.com/watch?v=${vid(1)}&t=125s`);
    expect(chrome.context.pages().length).toBe(tabs);
  });
});

test('Chromeを起動し直しても、動画とキーが残る', async () => {
  const at = mkdtempSync(path.join(tmpdir(), 'ytlib-profile-'));
  chrome = await launch(at);
  const page = await enterKey(chrome);
  await page.getByRole('dialog').press('Escape');
  await addVideo(page, 1);
  await chrome.context.close();
  chrome = await launch(at);
  const again = await open();
  await expect(again.locator('.item')).toContainText('動画その1');
  await expect(again.getByText('APIキーが未設定')).toHaveCount(0);
  await chrome.context.close();
});
