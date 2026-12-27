import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { FAKE_KEY, attachPanel, enterKey, launch, libraryUrl, vid, type Chrome } from './extensionChrome.ts';
import { expect, test } from './fixtures.ts';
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

  test('画像を貼って書き込んだノートが、読み直しても残る', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    await addVideo(page, 1);
    await choose(page, 1);
    await page.getByLabel('ノートの文章').pressSequentially('左右対称の分布');
    await paste(page);
    await page.getByLabel('画像の説明').fill('正規分布の図');
    await page.getByRole('button', { name: '書き込む', exact: true }).click();
    const r = (await page.locator('.canvas').boundingBox())!;
    await page.mouse.move(r.x + r.width * 0.1, r.y + r.height * 0.2); await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.6, r.y + r.height * 0.3, { steps: 8 }); await page.mouse.up();
    await page.getByRole('button', { name: '完了' }).click();
    await expect(page.getByText('保存しました')).toBeVisible();
    await page.reload();
    await choose(page, 1);
    await expect(page.getByLabel('ノートの文章').first()).toHaveValue('左右対称の分布');
    await expect(page.getByLabel('画像の説明')).toHaveValue('正規分布の図');
    await expect(page.locator('.pic .ink path')).toHaveCount(1);
    await expect.poll(() => page.locator('.pic img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
    await page.screenshot({ path: 'test-results/ext-library.png' });
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.screenshot({ path: 'test-results/ext-library-narrow.png' });
  });

  test('YouTubeで見ると、メモの時刻から、動画と横のパネルが開く。2回目は同じタブで移る', async () => {
    const page = await enterKey(chrome);
    await page.getByRole('dialog').press('Escape');
    await addVideo(page, 1);
    await choose(page, 1);
    await page.getByRole('tab', { name: /時刻メモ/ }).click();
    await page.getByLabel('メモの時刻').fill('2:05');
    await page.getByLabel('メモ', { exact: true }).fill('実例');
    await page.getByRole('button', { name: 'メモを追加' }).click();
    const opened = chrome.context.waitForEvent('page');
    await page.getByRole('button', { name: 'YouTubeで見る' }).click();
    const youtube = await opened;
    // 開いた直後は外部につながらず失敗するので、模擬のページを読み込み直す
    await expect.poll(() => youtube.reload().then(() => youtube.title(), () => '')).toBe('模擬の動画 - YouTube');
    expect(youtube.url()).toBe(`https://www.youtube.com/watch?v=${vid(1)}`);
    const panel = await attachPanel(chrome.cdp);
    await expect.poll(panel.text).toContain('実例');
    await page.bringToFront();
    const before = chrome.context.pages().length;
    await page.getByRole('button', { name: '02:05' }).click();
    await expect.poll(() => youtube.evaluate(() => document.querySelector('video')!.currentTime)).toBe(125);
    expect(chrome.context.pages().length).toBe(before);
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
