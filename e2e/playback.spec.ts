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
  await player(page).click();
  await expect.poll(() => time(page)).toBeGreaterThan(8);
  await expect(page.getByLabel('視聴状況', { exact: true })).toHaveValue('watching');
  await choose(page, 21);
  await expect.poll(() => time(page)).toBe(0);
  await choose(page, 20);
  expect(await time(page)).toBeGreaterThanOrEqual(8);
});
test('再生したままページを読み直しても、続きから始まる', async ({ page }) => {
  await choose(page, 22);
  await player(page).click();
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
