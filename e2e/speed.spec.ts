import { launch, libraryUrl } from './extensionChrome.ts';
import { expect, test } from './fixtures.ts';

test('5,000本でも、一覧が0.3秒以内に出る', async () => {
  const chrome = await launch();
  const page = await chrome.context.newPage();
  await page.goto(libraryUrl(chrome));
  await expect(page.getByText('まだ動画がありません')).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => { const r = indexedDB.open('library'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
    const tx = db.transaction(['videos', 'meta', 'themes', 'themeVideos', 'memos'], 'readwrite');
    const now = new Date().toISOString();
    tx.objectStore('themes').put({ id: 1, name: '研究', parentId: null, position: 0 });
    for (let i = 1; i <= 5000; i++) {
      const youtubeId = String(i).padStart(11, 'x');
      tx.objectStore('videos').put({ id: i, youtubeId, sourceUrl: `https://www.youtube.com/watch?v=${youtubeId}`, customName: null, status: 'unwatched',
        positionSec: 0, unavailable: false, createdAt: now, tags: i % 5 ? [] : ['重要'], hasNote: false, position: i });
      tx.objectStore('meta').put({ videoId: i, title: `たくさんの動画 ${i}`, thumbnailUrl: '', durationSec: 600, publishedAt: now, channelTitle: '見本', embeddable: true, fetchedAt: now });
      tx.objectStore('themeVideos').put({ themeId: 1, videoId: i, position: i });
      tx.objectStore('memos').put({ id: i, videoId: i, timeSec: i % 600, body: 'メモ', createdAt: now, updatedAt: now });
    }
    await new Promise<void>((ok, ng) => { tx.oncomplete = () => ok(); tx.onerror = () => ng(tx.error); });
    db.close();
  });
  await page.reload();
  await expect(page.locator('.item').first()).toBeVisible();
  // 押してから、読み直した一覧が画面に描かれるまで
  const switchTo = (name: string) => page.evaluate(async n => {
    const button = [...document.querySelectorAll<HTMLElement>('nav li button')].find(b => b.textContent!.startsWith(n))!;
    const from = performance.now();
    button.click();
    const frame = () => new Promise(ok => requestAnimationFrame(ok));
    do await frame(); while (document.querySelector('.list h2')!.textContent !== n || !document.querySelector('.item'));
    await frame();
    return Math.round(performance.now() - from);
  }, name);
  const times: number[] = [];
  for (let i = 0; i < 5; i++) for (const name of ['研究', 'すべての動画']) {
    await page.waitForTimeout(700); // 前の切り替えの、裏での読み直しが終わるのを待つ
    times.push(await switchTo(name));
  }
  console.log('一覧の切り替え(ms)', times.join(' '));
  expect([...times].sort((a, b) => a - b)[5]).toBeLessThan(300);
  await chrome.context.close();
});
