import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { attachPanel, enterKey, launch, libraryUrl, openPanel, pressIcon, vid, type Chrome } from './extensionChrome.ts';
import { expect, test } from './fixtures.ts';

let chrome: Chrome, youtube: Page;
test.beforeEach(async () => { chrome = await launch(); youtube = chrome.context.pages()[0]!; });
test.afterEach(() => chrome.context.close());

test('横のパネルから追加と時刻メモができ、開いている整理ページに読み直しなしで出る', async () => {
  const library = await enterKey(chrome);
  await library.getByRole('dialog').press('Escape');
  await youtube.bringToFront();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome, youtube);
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
  await panel.note('左右対称の分布。平均と中央値が一致する。');
  await expect.poll(panel.text).toContain('保存しました');
  await panel.shoot('test-results/panel.png');
  expect(await panel.overflow()).toBe(0);

  await youtube.evaluate(() => { document.querySelector('video')!.currentTime = 300; });
  await expect.poll(panel.time).toBe('05:00');
  await panel.click('01:15');
  await expect.poll(panel.time).toBe('01:15');
  expect(await youtube.evaluate(() => document.querySelector('video')!.paused)).toBe(false);

  // 書いた直後でも、見ているタブのまま整理ページへ移ってパネルが閉じ、書いた文も残る。YouTubeとの往復でタブは増えない
  await library.close();
  const pages = chrome.context.pages().length;
  await panel.note('最後の一行。');
  await panel.click('整理ページを開く');
  await expect.poll(panel.isOpen).toBe(false);
  await expect(youtube).toHaveURL(libraryUrl(chrome));
  await expect(youtube.locator('.item')).toContainText('視聴中');
  await youtube.locator('.item .open').click();
  await expect(youtube.getByLabel('ノートの文章')).toHaveValue(/左右対称.*最後の一行。/);
  await youtube.screenshot({ path: 'test-results/ext-after-close.png' });
  await youtube.getByRole('button', { name: 'YouTubeで見る' }).click();
  // 閉じる間際の再生位置から続きを見られる
  await expect(youtube).toHaveURL(`https://www.youtube.com/watch?v=${vid(1)}&t=75s`);
  const again = await attachPanel(chrome.cdp);
  await expect.poll(again.text).toContain('ここが要点');
  await again.click('整理ページを開く');
  await expect.poll(again.isOpen).toBe(false);
  await expect(youtube.getByLabel('ノートの文章')).toHaveValue(/最後の一行。/); // 選んでいた動画のまま
  expect(chrome.context.pages().length).toBe(pages);
});
test('タブを移ると、見ているタブに合わせて変わる。動画でないページからも、同じタブで整理ページへ移る', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(2)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('模擬の動画');
  const other = await chrome.context.newPage();
  await expect.poll(panel.text).toContain('YouTubeで動画を開くと');
  await other.close();
  await expect.poll(panel.text).toContain('模擬の動画');
  await youtube.goto('https://www.youtube.com/watch');
  await expect.poll(panel.text).toContain('YouTubeで動画を開くと');
  await panel.click('整理ページを開く');
  await expect(youtube.getByRole('heading', { name: '資料ライブラリ' })).toBeVisible();
  await expect.poll(panel.isOpen).toBe(false);
  expect(chrome.context.pages()).toHaveLength(1);
});
test('YouTubeの情報を1日1回更新する予約が入る', async () => {
  const worker = chrome.context.serviceWorkers()[0] ?? await chrome.context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await (globalThis as any).chrome.alarms.get('refresh'))?.periodInMinutes)).toBe(1440);
});
test('狭いパネルでも、画像を貼って書き込める。書きかけのメモは、パネルが閉じても残る', async () => {
  const library = await enterKey(chrome);
  await library.close();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(3)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(() => panel.count('.note textarea')).toBe(1);
  await panel.paste();
  await expect.poll(() => panel.count('.note figure')).toBe(1);
  await expect.poll(panel.text).toContain('01:15');
  await panel.click('書き込む');
  await expect.poll(() => panel.count('.canvas')).toBe(1);
  await panel.draw();
  await panel.shoot('test-results/panel-ink.png');
  expect(await panel.overflow()).toBe(0);
  await panel.click('完了');
  await expect.poll(() => panel.count('.pic .ink path')).toBe(1);
  await panel.write('途中のメモ');
  await panel.shoot('test-results/panel-image.png');
  await panel.click('整理ページを開く');
  await expect.poll(panel.isOpen).toBe(false);
  await youtube.goBack();
  const again = await openPanel(chrome, youtube);
  await expect.poll(() => again.count('.pic .ink path')).toBe(1);
  expect(await again.memo()).toBe('途中のメモ');
});
test('アイコンを押すと、動画ではパネルが開閉し、それ以外では同じタブで整理ページが出る', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(4)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('模擬の動画');
  await pressIcon(chrome, youtube);
  await expect.poll(panel.isOpen).toBe(false);
  const again = await openPanel(chrome, youtube);
  await expect.poll(again.text).toContain('模擬の動画'); // 開く途中では、アイコンの知らせを受け取れない

  await youtube.goto('https://www.youtube.com/watch'); // 個別の動画ではないページ
  await pressIcon(chrome, youtube);
  await expect(youtube).toHaveURL(libraryUrl(chrome));
  await expect.poll(panel.isOpen).toBe(false);

  await youtube.evaluate(() => { document.title = '読み直していない'; });
  await pressIcon(chrome, youtube);
  await youtube.waitForTimeout(500);
  expect(await youtube.title()).toBe('読み直していない');

  await youtube.goto('about:blank'); // YouTubeのほか
  await pressIcon(chrome, youtube);
  await expect(youtube.getByRole('heading', { name: '資料ライブラリ' })).toBeVisible();
  expect(await panel.isOpen()).toBe(false);
  expect(chrome.context.pages()).toHaveLength(1);
});
