import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const player = (page: Page) => page.getByTestId('fake-player');
const time = async (page: Page) => Number((await player(page).textContent())!.replace(/\D/g, ''));
const choose = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`動画その${n} `) }).click();
const memos = (page: Page) => page.getByRole('tab', { name: /時刻メモ/ }).click();

test.beforeEach(async ({ page, request }) => {
  await request.post('/api/import', { data: { url: 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop', themeId: null } });
  await page.goto('/');
});

test('再生し、別の動画へ移って戻ると続きから始まる', async ({ page }) => {
  await choose(page, 20);
  await page.locator('.player').click();
  await expect.poll(() => time(page)).toBeGreaterThan(8);
  await expect(page.getByLabel('視聴状況', { exact: true })).toHaveValue('watching');
  await choose(page, 21);
  await expect.poll(() => time(page)).toBe(0);
  await choose(page, 20);
  expect(await time(page)).toBeGreaterThanOrEqual(8);
});
test('再生したままページを読み直しても、続きから始まる', async ({ page }) => {
  await choose(page, 22);
  await page.locator('.player').click();
  await expect.poll(() => time(page)).toBeGreaterThan(8);
  await page.reload();
  await choose(page, 22);
  expect(await time(page)).toBeGreaterThanOrEqual(8);
});
test('埋め込み禁止の動画では、プレイヤーを出さずYouTubeで開く', async ({ page }) => {
  await choose(page, 14);
  await expect(page.getByText('投稿者の設定によりアプリ内で再生できません')).toBeVisible();
  await expect(page.getByRole('link', { name: 'YouTubeで開く' })).toHaveAttribute('href', /watch\?v=v+14$/);
  await expect(player(page)).toHaveCount(0);
});
test('時刻付きメモを残し、押すとその場面から再生し、読み直しても残る', async ({ page }) => {
  await choose(page, 30);
  await memos(page);
  await page.locator('.player').click();
  await expect.poll(() => time(page)).toBeGreaterThan(5);
  await page.locator('.player').click();
  const at = await time(page);
  await page.getByLabel('メモ', { exact: true }).fill('定義');
  await page.getByLabel('メモ', { exact: true }).press('Enter');
  const stamp = page.locator('.memos .stamp');
  await expect(stamp).toHaveText(`00:${String(at).padStart(2, '0')}`);
  await expect(page.locator('.item', { hasText: '動画その30' })).toContainText('メモ1件');
  await page.locator('.player').click();
  await expect.poll(() => time(page)).toBeGreaterThan(at + 10);
  await stamp.click();
  expect(await time(page)).toBeLessThan(at + 8);
  await page.screenshot({ path: 'test-results/memo.png' });
  await page.reload();
  await choose(page, 30);
  await memos(page);
  await expect(page.locator('.memos')).toContainText('定義');
});
test('埋め込み禁止の動画では、メモの時刻からYouTubeをその位置で開く', async ({ page, context }) => {
  await choose(page, 14);
  await memos(page);
  await page.getByLabel('メモの時刻').fill('1:30');
  await page.getByLabel('メモ', { exact: true }).fill('ここ');
  await page.getByLabel('メモ', { exact: true }).press('Enter');
  const opened = context.waitForEvent('request', r => r.url().includes('/watch?'));
  await page.getByRole('button', { name: '01:30' }).click();
  expect((await opened).url()).toMatch(/watch\?v=v+14&t=90s$/);
});
test('題名の場所で自分用の名前を付け、Escでは変えない', async ({ page }) => {
  await choose(page, 40);
  await page.getByRole('button', { name: '自分用の名前を付ける' }).click();
  await page.screenshot({ path: 'test-results/rename.png' });
  await page.keyboard.type('ゼミの導入');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'ゼミの導入' })).toBeVisible();
  await expect(page.locator('.item', { hasText: 'ゼミの導入' })).toBeVisible();
  await page.screenshot({ path: 'test-results/renamed.png' });
  await page.getByRole('button', { name: '自分用の名前を直す' }).click();
  await page.keyboard.type('やめる');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.item', { hasText: 'ゼミの導入' })).toBeVisible();
});
test('映像の外の操作バーで、再生、停止、コマ送り、移動ができる', async ({ page }) => {
  await choose(page, 41);
  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(5);
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await page.getByLabel('再生位置').fill('300');
  expect(await time(page)).toBe(300);
  await page.getByRole('button', { name: 'コマ送り' }).click();
  await expect(player(page)).toContainText('300.03');
  await page.screenshot({ path: 'test-results/controls.png' });
  // バーは映像に重ねない（YouTubeの規約）
  const video = (await page.locator('.player').boundingBox())!, bar = (await page.locator('.controls').boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(video.y + video.height);
});
test('外の操作バーで音量と字幕を変え、次の動画でも同じ設定を使う', async ({ page }) => {
  await choose(page, 42);
  await page.getByLabel('字幕').selectOption({ label: '日本語（自動翻訳）' });
  await page.getByLabel('音量').fill('70');
  await expect(player(page)).toHaveAttribute('data-caption', 'ja');
  await choose(page, 43);
  await expect(player(page)).toHaveAttribute('data-caption', 'ja');
  await expect(page.getByLabel('音量')).toHaveValue('70');
});
test('全画面では、映像に重ねずに操作バーを出し入れする', async ({ page }) => {
  await choose(page, 44);
  await page.getByRole('button', { name: '再生', exact: true }).click();
  await page.getByRole('button', { name: '全画面' }).click();
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const height = await page.evaluate(() => innerHeight);
  await page.mouse.move(700, height - 10);
  await expect.poll(async () => (await box('.controls')).height).toBeGreaterThan(50);
  const video = await box('.player'), bar = await box('.controls');
  expect(video.y + video.height).toBeLessThanOrEqual(bar.y + 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual(height + 1);
  await page.screenshot({ path: 'test-results/fullscreen.png' });
  await page.mouse.move(700, 200);
  await expect.poll(async () => (await box('.player')).height).toBe(height);
  await page.mouse.move(700, height - 10);
  await page.getByRole('button', { name: '全画面を終える' }).click();
  await expect(page.locator('.list')).toBeInViewport();
});
