import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const player = (page: Page) => page.getByTestId('fake-player');
const time = async (page: Page) => Number((await player(page).textContent())!.replace(/\D/g, ''));
const choose = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`動画その${n} `) }).click();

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
  await expect(page.locator('.memos')).toContainText('定義');
});
test('埋め込み禁止の動画では、メモの時刻からYouTubeをその位置で開く', async ({ page, context }) => {
  await choose(page, 14);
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
test('再生中は、映像の下のほうでだけプレイヤーにマウスが届く', async ({ page }) => {
  await choose(page, 42);
  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(1);
  const r = (await page.locator('.player').boundingBox())!;
  const under = () => page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement).dataset.testid ?? 'box', [r.x + r.width / 2, r.y + r.height - 20]);
  await page.mouse.move(r.x + r.width / 2, r.y + 150);
  expect(await under()).toBe('box');
  await page.mouse.move(r.x + r.width / 2, r.y + r.height - 20);
  await expect.poll(under).toBe('fake-player');
  await page.mouse.move(r.x + r.width / 2, r.y + 150);
  await expect.poll(async () => { await page.mouse.move(r.x + r.width / 2 + Math.random() * 20, r.y + 150); return page.locator('.player').getAttribute('data-mouse'); }).toBe('off');
});
test('停止中に「字幕・画質・全画面」を押すと、次にすることが出て、映像から離れると戻る', async ({ page }) => {
  await choose(page, 43);
  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(1);
  await page.getByRole('button', { name: '停止', exact: true }).click();
  await page.getByRole('button', { name: '字幕・画質・全画面' }).click();
  await expect(page.getByText('映像にマウスを乗せてください')).toBeVisible();
  // マウスが乗ったままでも、押した色で文字が読める
  await expect(page.getByRole('button', { name: '字幕・画質・全画面' })).toHaveCSS('background-color', await page.getByRole('button', { name: '再生', exact: true }).evaluate(b => getComputedStyle(b).backgroundColor));
  await page.screenshot({ path: 'test-results/open.png' });
  await player(page).hover();
  await expect(page.locator('.player')).toHaveAttribute('data-mouse', 'on');
  await page.getByRole('heading', { name: '動画その43' }).hover();
  await expect(page.getByText('映像にマウスを乗せてください')).toHaveCount(0);
});
