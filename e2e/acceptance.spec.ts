import { mkdirSync } from 'node:fs';
import { enterKey, launch, vid } from './extensionChrome.ts';
import { expect, test } from './fixtures.ts';

// 設計書6章のうち、ほかのテストで通していない2つ。
// 3はbackup、4・6はlibrary、5・6はextension、7はlibraryOrganize、9はspeedで確かめる
test('アプリなしで使え、30日を過ぎたYouTubeの情報は出ず、自分のデータは残る', async () => {
  const chrome = await launch();
  const asked: string[] = [];
  chrome.context.on('request', r => { if (/^https?:/.test(r.url())) asked.push(new URL(r.url()).host); });
  const page = await enterKey(chrome);
  await page.getByRole('dialog').press('Escape');
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await page.getByLabel('動画またはプレイリストのURL').fill(`https://youtu.be/${vid(1)}`);
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await page.locator('.item .open').click();
  await page.getByLabel('タグを追加').fill('重要');
  await page.getByLabel('タグを追加').press('Enter');
  await expect(page.locator('.item')).toContainText('#重要');
  await page.getByLabel('ノートの文章').fill('左右対称の分布');
  await expect(page.getByText('保存しました')).toBeVisible();
  await expect(page.locator('.item')).toContainText('動画その1');
  expect(new Set(asked)).toEqual(new Set(['127.0.0.1:4397'])); // 模擬のYouTubeだけ。アプリの4317へはつながない

  // キーを外して取り直せない状態にし、読み取った日を31日前にする
  await page.evaluate(async () => {
    await (globalThis as any).chrome.storage.local.clear();
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('library'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction('meta', 'readwrite'), meta = tx.objectStore('meta');
    meta.getAll().onsuccess = e => {
      for (const m of (e.target as IDBRequest).result) meta.put({ ...m, fetchedAt: new Date(Date.now() - 31 * 86_400_000).toISOString() });
    };
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); });
    db.close();
  });
  await page.reload();
  await expect(page.locator('.item')).toContainText('#重要');
  await expect(page.getByLabel('ノートの文章')).toHaveValue('左右対称の分布');
  expect(await page.locator('body').innerText()).not.toMatch(/動画その1|見本チャンネル/);
  const search = page.getByRole('searchbox', { name: '検索' });
  await search.fill('動画その1');
  await expect(page.locator('.item')).toHaveCount(0);
  await search.fill('左右対称');
  await expect(page.locator('.item')).toHaveCount(1);
  mkdirSync('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/ext-expired.png' });
  await chrome.context.close();
});
