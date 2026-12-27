import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { enterKey, launch, openPanel, vid, type Chrome } from './extensionChrome.ts';
import { expect, test } from './fixtures.ts';

let chrome: Chrome, youtube: Page;
test.beforeEach(async () => { chrome = await launch(); youtube = chrome.context.pages()[0]!; });
test.afterEach(() => chrome.context.close());

test('横のパネルから追加と時刻メモができ、開いている整理ページに読み直しなしで出る', async () => {
  const library = await enterKey(chrome);
  await library.getByRole('dialog').press('Escape');
  await youtube.bringToFront();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome);
  await expect.poll(panel.text).toContain('まだライブラリにない動画です');
  await panel.click('ライブラリに追加');
  await expect.poll(panel.text).toContain('動画その1');
  await expect.poll(panel.time).toBe('01:15');
  await panel.write('ここが要点');
  await panel.click('メモを追加');
  await expect.poll(panel.text).toContain('ここが要点');
  await expect(library.locator('.item')).toContainText('動画その1');
  await library.locator('.item .open').click();
  await library.getByRole('tab', { name: /時刻メモ/ }).click();
  await expect(library.locator('.memos li')).toHaveText(/01:15.*ここが要点/);
  mkdirSync('test-results', { recursive: true });
  await panel.shoot('test-results/panel.png');

  // すでに開いている整理ページへ移り、2枚目は開かない
  const pages = chrome.context.pages().length;
  await panel.click('整理ページを開く');
  await expect.poll(() => library.evaluate(() => document.visibilityState)).toBe('visible');
  expect(chrome.context.pages().length).toBe(pages);
  await youtube.bringToFront();

  await youtube.evaluate(() => { document.querySelector('video')!.currentTime = 300; });
  await expect.poll(panel.time).toBe('05:00');
  await panel.click('01:15');
  await expect.poll(panel.time).toBe('01:15');
  expect(await youtube.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
});
test('タブを移ると、見ているタブに合わせて変わる', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(2)}`);
  const panel = await openPanel(chrome);
  await expect.poll(panel.text).toContain('模擬の動画');
  const opened = chrome.context.waitForEvent('page');
  await panel.click('整理ページを開く');
  const library = await opened;
  await expect(library.getByRole('heading', { name: '資料ライブラリ' })).toBeVisible();
  await library.close();
  await youtube.bringToFront();
  const other = await chrome.context.newPage();
  await expect.poll(panel.text).toContain('YouTubeで動画を開くと');
  await other.close();
  await expect.poll(panel.text).toContain('模擬の動画');
});
test('YouTubeの情報を1日1回更新する予約が入る', async () => {
  const worker = chrome.context.serviceWorkers()[0] ?? await chrome.context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await (globalThis as any).chrome.alarms.get('refresh'))?.periodInMinutes)).toBe(1440);
});
