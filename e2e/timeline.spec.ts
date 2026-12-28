import { expect, test } from '@playwright/test';
import { enterKey, launch, vid, type Chrome } from './extensionChrome.ts';

let chrome: Chrome;
test.beforeEach(async () => { chrome = await launch(); });
test.afterEach(() => chrome.context.close());

test('学びノートの上の線で、時刻メモを書き、乗せて読み、直し、その場面へ移れる', async () => {
  const page = await enterKey(chrome);
  await page.getByRole('dialog').press('Escape');
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await page.getByLabel('動画またはプレイリストのURL').fill(`https://youtu.be/${vid(1)}`);
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await page.locator('.item .open').click();
  const line = page.locator('.line'), marks = page.locator('.mark'), bubble = page.locator('.bubble');
  await expect(line).toBeVisible();
  const box = (await line.boundingBox())!;
  const write = async (time: string, text: string) => {
    await page.getByRole('button', { name: 'メモを追加' }).click();
    await expect(page.getByLabel('メモ', { exact: true })).toBeFocused();
    await page.getByLabel('メモの時刻').fill(time);
    if (!time) await page.screenshot({ path: 'test-results/timeline-write.png' });
    await page.getByLabel('メモ', { exact: true }).fill(text); await page.keyboard.press('Enter');
    await expect(bubble).toBeHidden();
  };
  await page.mouse.move(box.x + box.width / 2, box.y + 26);
  await expect(page.locator('.pointed')).toHaveText(/^0(5:00|4:59)$/);
  await write('0:12', '始まり');
  await write('5:00', '真ん中の要点。長めの文も、枠の中で折り返して読めるかを確かめるための文章です。');
  await write('5:18', 'すぐ後の補足');
  await write('9:48', '終わり');
  await expect(marks).toHaveCount(3); // 近い2件は1つにまとまる
  await write('', '動画全体の感想');
  await expect(page.locator('.whole-mark')).toBeVisible();

  // 端の目印でも、枠が画面からはみ出さない。書いている学びノートからカーソルを奪わない
  await page.getByLabel('ノートの文章').click(); await page.keyboard.type('学び');
  for (const [i, text] of ['始まり', '真ん中', '終わり'].entries()) {
    await marks.nth(i).hover();
    await expect(bubble).toContainText(text);
    const b = (await bubble.boundingBox())!, d = (await page.locator('.detail').boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(d.x); expect(b.x + b.width).toBeLessThanOrEqual(d.x + d.width);
    if (i === 1) {
      await page.screenshot({ path: 'test-results/timeline-hover.png' });
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 }); await page.waitForTimeout(400);
      await expect(bubble).toBeVisible(); // 枠へ移っても消えない
      await page.mouse.move(box.x, box.y + 300);
      await expect(bubble).toBeHidden();
    }
  }
  await page.keyboard.type('の続き');
  await expect(page.getByLabel('ノートの文章')).toHaveText('学びの続き');
  expect(await page.locator('.detail').evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);

  await marks.nth(2).click();
  await page.getByRole('button', { name: '直す', exact: true }).click();
  await page.getByLabel('時刻', { exact: true }).fill('7:30'); await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('button', { name: /^07:30のメモ/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '一覧 5件' }).click();
  await expect(page.locator('.memos li')).toHaveCount(5);
  await page.screenshot({ path: 'test-results/timeline-list.png' });
  await page.reload();
  await expect(marks).toHaveCount(3);
  await expect(page.locator('.memos li')).toHaveCount(5); // 開いていた一覧も戻る

  // 線の空いた所を押すと、同じタブで動画のその場面が開く
  const now = (await line.boundingBox())!, tabs = chrome.context.pages().length;
  await page.mouse.click(now.x + now.width * 0.25, now.y + 26);
  await expect(page).toHaveURL(new RegExp(`^https://www\\.youtube\\.com/watch\\?v=${vid(1)}&t=1(49|50)s$`));
  expect(chrome.context.pages()).toHaveLength(tabs);
});
