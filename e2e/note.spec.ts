import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { paste } from './paste.ts';

const choose = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`動画その${n} `) }).click();
const text = (page: Page) => page.getByLabel('ノートの文章');

test.beforeEach(async ({ page, request }) => {
  await request.post('/api/import', { data: { url: 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop', themeId: null } });
  await page.goto('/');
});

test('画像を貼って説明を書き、すぐタブを閉じても、両方残る', async ({ page, context }) => {
  await choose(page, 20);
  await page.locator('.player').click();
  await expect(page.getByTestId('fake-player')).toHaveText(/模擬 [1-9]/);
  await page.locator('.player').click();
  await text(page).pressSequentially('左右対称の分布');
  await paste(page);
  await expect(page.getByLabel('画像の説明')).toBeFocused();
  await page.keyboard.type('正規分布の図');
  page.on('dialog', d => d.accept());
  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;

  const again = await context.newPage();
  await again.goto('/');
  await expect(again.locator('.item', { hasText: '動画その20' })).toContainText('ノートあり');
  await choose(again, 20);
  await expect(text(again).first()).toHaveValue('左右対称の分布');
  await expect(again.getByLabel('画像の説明')).toHaveValue('正規分布の図');
  await expect(again.locator('.cap .stamp')).toHaveText(/^00:0[1-9]$/);
  await expect.poll(() => again.locator('.pic img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
  await again.screenshot({ path: 'test-results/note.png' });
  await again.getByRole('button', { name: '広げて書く' }).click();
  await again.screenshot({ path: 'test-results/note-wide.png' });
  await again.setViewportSize({ width: 1000, height: 800 });
  await again.screenshot({ path: 'test-results/note-narrow.png' });
});
test('2つのタブで同じノートを直すと、後から保存した側に知らせ、上書きしない', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/');
  await choose(page, 21); await choose(other, 21);
  await text(page).pressSequentially('先');
  await expect(page.getByText('保存しました')).toBeVisible();
  await text(other).pressSequentially('後');
  await expect(other.getByRole('alert')).toContainText('別のタブでこのノートが更新されました');
  await expect(text(other)).toHaveValue('後');
  await other.getByRole('button', { name: '最新を読み込む' }).click();
  await expect(text(other)).toHaveValue('先');
});
test('画像でないファイルを選ぶと、理由を示す', async ({ page }) => {
  await choose(page, 22);
  await page.getByLabel('画像のファイル').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('<html>') });
  await expect(page.getByRole('alert')).toContainText('画像を読み込めませんでした');
});
