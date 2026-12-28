import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { FAKE_KEY, enterKey, launch, libraryUrl, profileWithDownloads, reinstall, vid } from './extensionChrome.ts';
import { paste } from './paste.ts';

test('控えを取り、アドオンを削除して入れ直しても、控えから元に戻せる', async () => {
  const { profile, downloads } = profileWithDownloads();
  const chrome = await launch(profile, true);
  const folder = path.join(downloads, '資料ライブラリの控え');
  let page = await enterKey(chrome);
  await page.getByRole('dialog').press('Escape');
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await page.getByLabel('動画またはプレイリストのURL').fill(`https://youtu.be/${vid(1)}`);
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await page.locator('.item .open').click();
  await page.getByLabel('ノートの文章').fill('左右対称の分布');
  await paste(page);
  await expect(page.locator('.pic')).toBeVisible();
  await page.keyboard.type('正規分布の図');
  await expect(page.getByText('保存しました')).toBeVisible();
  await page.getByRole('button', { name: 'メモを追加' }).click();
  await page.getByLabel('メモの時刻').fill('2:05');
  await page.getByLabel('メモ', { exact: true }).fill('実例');
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('button', { name: /^02:05のメモ/ })).toBeVisible();

  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: '今すぐ控えを取る' }).click();
  await expect(page.getByText('控えを取りました')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/最後の控え/)).toBeVisible();
  await page.screenshot({ path: 'test-results/ext-backup.png' });
  // 2回目も同じ名前へ上書きし、写しを増やさない
  await page.getByRole('button', { name: '今すぐ控えを取る' }).click();
  await expect(page.getByText('控えを取りました')).toBeVisible();
  const data = readdirSync(folder).filter(f => f.startsWith('data-'));
  expect(data).toHaveLength(1);
  expect(readdirSync(path.join(folder, 'images'))).toEqual([expect.stringMatching(/^[0-9a-f-]{36}\.png$/)]);
  const text = readFileSync(path.join(folder, data[0]!), 'utf8');
  expect(text).toContain('左右対称の分布');
  expect(text).not.toContain(FAKE_KEY);
  expect(text).not.toContain('動画その1');

  // フォルダが消えても、次に開いたときに、控え済みの画像も含めて書き直す
  // Chromeは、ファイルがまだあるかを10秒に1回までしか調べない。普段の控えは1分以上あくので、ここでもあける
  test.setTimeout(60_000);
  rmSync(folder, { recursive: true });
  await page.waitForTimeout(11_000);
  await page.reload();
  await expect.poll(() => existsSync(path.join(folder, data[0]!)), { timeout: 10_000 }).toBe(true);
  expect(readdirSync(path.join(folder, 'images'))).toHaveLength(1);
  // 変わりがなければ、開き直しても書かない。書いている途中で開き直すと書き直すので、終わるまで待つ
  const busy = () => page.evaluate(async () => (await navigator.locks.query()).held!.some(l => l.name === 'library-backup'));
  await expect.poll(busy, { timeout: 10_000 }).toBe(false);
  const written = statSync(path.join(folder, data[0]!)).mtimeMs;
  await page.reload();
  await expect(page.locator('.item')).toHaveCount(1);
  await expect.poll(busy).toBe(true); // フォルダがあるかを調べている
  await expect.poll(busy, { timeout: 10_000 }).toBe(false);
  expect(statSync(path.join(folder, data[0]!)).mtimeMs).toBe(written);

  await reinstall(chrome);
  page = await chrome.context.newPage();
  await page.goto(libraryUrl(chrome));
  await expect(page.getByText('まだ動画がありません')).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByLabel(/控えのフォルダ/).setInputFiles(folder);
  await expect(page.getByText(/動画1本、テーマ0個、メモ1件、ノート1件、画像1枚/)).toBeVisible();
  await page.screenshot({ path: 'test-results/ext-restore.png' });
  await page.getByRole('button', { name: 'この控えから戻す' }).click();
  await expect(page.getByText(/控えから戻しました/)).toBeVisible();
  await page.getByRole('button', { name: '閉じる' }).click();
  await page.locator('.item .open').click();
  await expect(page.getByLabel('ノートの文章')).toHaveText(/^左右対称の分布.*正規分布の図$/);
  await expect.poll(() => page.locator('.pic img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
  await expect(page.getByRole('button', { name: /^02:05のメモ/ })).toBeVisible();

  // ノートを開いたまま、もう一度戻す。画面のノートも戻り、続きを書いても食い違わない
  const note = page.getByLabel('ノートの文章');
  await note.fill('戻すと消える文');
  await expect(page.getByText('保存しました')).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: '今すぐ控えを取る' }).click();
  await expect(page.getByText('控えを取りました')).toBeVisible();
  await page.getByLabel(/控えのフォルダ/).setInputFiles(folder);
  const list = page.getByLabel('どの控えに戻しますか');
  await expect(list.locator('option').first()).toHaveText(/^\d{4}年\d+月\d+日 \d+:\d\d/);
  await page.screenshot({ path: 'test-results/ext-restore-list.png' });
  await list.selectOption({ index: await list.locator('option').count() - 1 }); // いちばん古い控え
  await page.getByRole('button', { name: 'この控えから戻す' }).click();
  await page.getByRole('button', { name: '置き換える' }).click();
  await expect(page.getByText(/控えから戻しました/)).toBeVisible();
  await page.getByRole('button', { name: '閉じる' }).click();
  await expect(note).toHaveText(/^左右対称の分布.*正規分布の図$/);
  await note.fill('戻した後の続き');
  await expect(page.getByText('保存しました')).toBeVisible();
  await chrome.context.close();
});
