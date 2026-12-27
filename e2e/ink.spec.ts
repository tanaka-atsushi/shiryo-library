import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { paste } from './paste.ts';

const choose = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`動画その${n} `) }).click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** 書き込み画面の中の位置。左上が0、右下が1 */
async function spot(page: Page, x: number, y: number) {
  const r = (await page.locator('.canvas').boundingBox())!;
  return { x: r.x + r.width * x, y: r.y + r.height * y };
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await spot(page, ...from), b = await spot(page, ...to);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up();
}
const lines = (page: Page) => page.locator('.pic .ink path');
async function hash(page: Page) {
  const src = await page.locator('.pic img').getAttribute('src');
  return createHash('sha256').update(await (await page.request.get(src!)).body()).digest('hex');
}
async function start(page: Page, n: number) {
  await choose(page, n);
  await expect(page.getByLabel('ノートの文章')).toBeVisible();
  await paste(page);
  await button(page, '書き込む').click();
}

test.beforeEach(async ({ page, request }) => {
  await request.post('/api/import', { data: { url: 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop', themeId: null } });
  await page.goto('/');
});

test('ペンとマーカーで書き込み、読み直しても残り、1本ずつ消せて、元画像は変わらない', async ({ page }) => {
  await start(page, 20);
  const original = await hash(page);
  await drag(page, [0.1, 0.2], [0.6, 0.2]);
  await button(page, 'マーカー').click();
  await drag(page, [0.1, 0.52], [0.7, 0.52]);
  await page.screenshot({ path: 'test-results/ink.png' });
  await button(page, '完了').click();
  await expect(lines(page)).toHaveCount(2);
  await expect(page.getByText('保存しました')).toBeVisible();

  await page.reload();
  await choose(page, 20);
  await expect(lines(page)).toHaveCount(2);
  await button(page, '広げて書く').click();
  await page.screenshot({ path: 'test-results/ink-note.png' });
  await button(page, '書き込みを直す').click();
  await button(page, '消しゴム').click();
  await drag(page, [0.3, 0.1], [0.3, 0.3]);
  await page.keyboard.press('Escape');
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toHaveClass('marker');
  await expect(page.getByText('保存しました')).toBeVisible();
  await page.reload();
  await choose(page, 20);
  await expect(lines(page)).toHaveCount(1);
  expect(await hash(page)).toBe(original);
});
test('指とペンの操作でも描ける', async ({ page, context }) => {
  await start(page, 21);
  const cdp = await context.newCDPSession(page);
  const a = await spot(page, 0.2, 0.2), b = await spot(page, 0.2, 0.8), c = await spot(page, 0.6, 0.8);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [b] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.canvas path')).toHaveCount(1);
  const pen = { button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' } as const;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...b, ...pen });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...c, ...pen });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...c, ...pen });
  await expect(page.locator('.canvas path')).toHaveCount(2);
  for (const d of await page.locator('.canvas path').evaluateAll(x => x.map(p => p.getAttribute('d')!))) expect(d).toContain('L');
});
