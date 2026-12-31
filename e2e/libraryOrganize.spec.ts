import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { logIn, launch, libraryUrl, vid, type Chrome } from './extensionChrome.ts';

let chrome: Chrome;
const test = base.extend({
  page: async ({}, use) => {
    const page = await chrome.context.newPage();
    await page.setViewportSize({ width: 1440, height: 900 });
    await use(page);
    await page.close();
  },
});
// 前のテストの内容を引き継ぐ手順なので、同じChromeを使い続ける
test.beforeAll(async () => { chrome = await launch(); await (await logIn(chrome)).close(); });
test.afterAll(() => chrome.context.close());

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
const titles = (page: Page) => page.locator('.item strong').allTextContents();

async function addUrl(page: Page, url: string, summary: string) {
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await page.getByLabel('動画またはプレイリストのURL').fill(url);
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByText(summary)).toBeVisible();
}
async function drag(page: Page, from: Locator, to: Locator) {
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  // dnd-kitは誤クリックを防ぐため、離した直後の50ミリ秒はクリックを無視する
  await page.waitForTimeout(100);
}

test('集めて、分類して、並べ替え、読み直しても残る', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  for (const n of [1, 2, 3]) await addUrl(page, `https://youtu.be/${vid(n)}`, '追加1件、登録済み0件、取得不可0件');
  await expect(page.locator('.item')).toHaveCount(3);

  await page.getByRole('button', { name: 'テーマを追加' }).click();
  await page.getByLabel('テーマの名前').fill('研究');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(nav(page, '研究')).toBeVisible();
  const row = (n: number) => page.locator('.item', { hasText: `動画その${n}` });
  for (const n of [1, 2, 3]) {
    await drag(page, row(n).locator('strong'), nav(page, '研究'));
    await expect(nav(page, '研究')).toContainText(String(n));
  }
  await nav(page, '研究').click();
  await expect.poll(() => titles(page)).toEqual(['動画その1', '動画その2', '動画その3']);
  await drag(page, row(3).locator('.grip'), row(1).locator('.grip'));
  await expect.poll(() => titles(page)).toEqual(['動画その3', '動画その1', '動画その2']);

  await row(1).getByRole('checkbox').check();
  await row(3).getByRole('checkbox').check();
  await expect(page.getByText('2本を選択中')).toBeVisible();
  await page.getByLabel('付けるタグ').fill('重要');
  await page.getByRole('button', { name: 'タグを付ける' }).click();
  await expect(row(3)).toContainText('#重要');

  await page.reload();
  await nav(page, '研究').click();
  await expect.poll(() => titles(page)).toEqual(['動画その3', '動画その1', '動画その2']);
  await page.getByLabel('タグで絞り込む').selectOption('重要');
  await expect.poll(() => titles(page)).toEqual(['動画その3', '動画その1']);
});

test('キーボードだけで並べ替えられる', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  await nav(page, '研究').click();
  await expect(page.locator('.item')).toHaveCount(3);
  const before = await titles(page);
  await page.locator('.grip').first().focus();
  for (const key of ['Space', 'ArrowDown', 'Space']) { await page.keyboard.press(key); await page.waitForTimeout(300); }
  await expect.poll(() => titles(page)).toEqual([before[1], before[0], before[2]]);
});

test('120本のプレイリストを取り込み、2回目は増えない', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  const list = 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop';
  await addUrl(page, list, '追加116件、登録済み3件、取得不可1件');
  await addUrl(page, list, '追加0件、登録済み119件、取得不可1件');
  await expect(nav(page, 'すべての動画')).toContainText('119');
  await page.locator('.item').first().getByRole('button', { name: /動画その/ }).click();
  await page.screenshot({ path: 'test-results/library.png' });
});

test('すべての動画、未整理、絞り込み中でも並べ替えられる', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  const swapFirstTwo = async () => {
    await expect(page.locator('.item').nth(1)).toBeVisible();
    const before = (await titles(page)).slice(0, 2);
    await drag(page, page.locator('.item').nth(1).locator('strong'), page.locator('.item').nth(0).locator('strong'));
    await expect.poll(async () => (await titles(page)).slice(0, 2)).toEqual([before[1], before[0]]);
    return [before[1], before[0]];
  };
  await swapFirstTwo();
  await nav(page, '未整理').click();
  await swapFirstTwo();
  await nav(page, '研究').click();
  await page.getByLabel('タグで絞り込む').selectOption('重要');
  await expect(page.locator('.item')).toHaveCount(2);
  const after = await swapFirstTwo();
  await page.reload();
  await nav(page, '研究').click();
  await page.getByLabel('タグで絞り込む').selectOption('重要');
  await expect.poll(() => titles(page)).toEqual(after);
});

test('自動の並べ替え中はドラッグで順番が変わらず、テーマには入れられる', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  await expect(page.locator('.item').nth(1)).toBeVisible();
  const mine = await titles(page);
  await page.getByLabel('並べ替え', { exact: true }).selectOption({ label: '題名順' });
  await expect.poll(async () => (await titles(page)).slice(0, 4)).toEqual(['動画その1', '動画その2', '動画その3', '動画その4']);
  await drag(page, page.locator('.item').nth(1).locator('strong'), page.locator('.item').nth(0).locator('strong'));
  expect((await titles(page)).slice(0, 2)).toEqual(['動画その1', '動画その2']);
  await drag(page, page.locator('.item').nth(3).locator('strong'), nav(page, '研究'));
  await expect(nav(page, '研究')).toContainText('4');
  await page.getByLabel('並べ替え', { exact: true }).selectOption({ label: '自分の順番' });
  await expect.poll(() => titles(page)).toEqual(mine);
});

test('テーマと子テーマを、ラインの出た所へドラッグで並べ替えられる', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  const add = async (button: string, name: string) => {
    await page.getByRole('button', { name: button }).click();
    await page.getByLabel('テーマの名前').fill(name);
    await page.getByRole('button', { name: '保存' }).click();
    await expect(nav(page, name)).toBeVisible();
  };
  for (const name of ['数学', '音楽']) await add('テーマを追加', name);
  await nav(page, '数学').click();
  for (const name of ['代数', '幾何', '解析']) await add('下の階層にテーマを作る', name);
  const names = () => page.locator('.nav .gap button span:first-child').allTextContents();
  await expect.poll(names).toEqual(['研究', '数学', '代数', '幾何', '解析', '音楽']);

  /** nameを、toの端の近くか真ん中まで運び、ラインを確かめてから離す */
  const move = async (name: string, to: string, edge: 'top' | 'middle' | 'bottom', line: number, shot = '') => {
    const [a, b] = [(await nav(page, name).boundingBox())!, (await nav(page, to).boundingBox())!];
    await page.mouse.move(a.x + 40, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 40, { top: b.y + 5, middle: b.y + b.height / 2, bottom: b.y + b.height - 5 }[edge], { steps: 12 });
    await page.waitForTimeout(100);
    expect(await page.locator('.nav .before, .nav .after, .nav .into').count()).toBe(line);
    if (shot) await page.screenshot({ path: `test-results/${shot}.png` });
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  await move('解析', '代数', 'top', 1, 'theme-line-child');
  await expect.poll(names).toEqual(['研究', '数学', '解析', '代数', '幾何', '音楽']);
  await move('解析', '代数', 'bottom', 1);
  await expect.poll(names).toEqual(['研究', '数学', '代数', '解析', '幾何', '音楽']);
  await move('解析', '代数', 'bottom', 0); // もとの場所
  await move('代数', '幾何', 'bottom', 1);
  await expect.poll(names).toEqual(['研究', '数学', '解析', '幾何', '代数', '音楽']);
  await move('数学', '研究', 'top', 1, 'theme-line'); // 子も一緒に動く
  await expect.poll(names).toEqual(['数学', '解析', '幾何', '代数', '研究', '音楽']);
  await move('研究', '音楽', 'bottom', 1);
  await expect.poll(names).toEqual(['数学', '解析', '幾何', '代数', '音楽', '研究']);

  // 子を別の親へ移す
  const inside = (name: string) => page.locator('.nav .gap > li').filter({ has: page.locator(':scope > button', { hasText: name }) }).locator('li button span:first-child').allTextContents();
  await move('代数', '音楽', 'middle', 1, 'theme-line-into'); // 子のいない親
  await expect.poll(() => inside('音楽')).toEqual(['代数']);
  await move('解析', '代数', 'bottom', 1);
  await expect.poll(() => inside('音楽')).toEqual(['代数', '解析']);
  await move('幾何', '音楽', 'bottom', 1); // 親に重ねると先頭
  await expect.poll(() => inside('音楽')).toEqual(['幾何', '代数', '解析']);
  await move('代数', '数学', 'middle', 1); // 子がいなくなった親へ戻す
  await expect.poll(() => inside('数学')).toEqual(['代数']);
  await move('代数', '数学', 'bottom', 0); // もとの場所
  const last = ['数学', '代数', '音楽', '幾何', '解析', '研究'];
  await expect.poll(names).toEqual(last);
  await expect(page.locator('.tools h2')).toHaveText('数学'); // 運んでも、開いているテーマは変わらない
  await page.reload();
  await expect.poll(names).toEqual(last);
  expect(await inside('音楽')).toEqual(['幾何', '解析']);

  // 子を親にし、子のない親を子にする
  await move('幾何', '研究', 'top', 1, 'theme-line-out');
  await expect.poll(names).toEqual(['数学', '代数', '音楽', '解析', '幾何', '研究']);
  expect(await inside('音楽')).toEqual(['解析']); expect(await inside('幾何')).toEqual([]);
  await move('音楽', '幾何', 'middle', 1); // 子のいる親は、子にならず、間に入る
  expect(await inside('音楽')).toEqual(['解析']);
  await expect.poll(names).toEqual(['数学', '代数', '幾何', '音楽', '解析', '研究']);
  await move('幾何', '解析', 'top', 1);
  await expect.poll(() => inside('音楽')).toEqual(['幾何', '解析']);
  await expect.poll(names).toEqual(last);
  await page.reload();
  await expect.poll(() => inside('音楽')).toEqual(['幾何', '解析']);

  // 動画は、親にも子にも入れられる
  await nav(page, 'すべての動画').click();
  await drag(page, page.locator('.item strong').first(), nav(page, '幾何'));
  await expect(nav(page, '幾何')).toHaveText(/1$/); await expect(nav(page, '音楽')).toHaveText(/0$/);
  await drag(page, page.locator('.item strong').first(), nav(page, '数学'));
  await expect(nav(page, '数学')).toHaveText(/1$/);
  // 一覧の外で離すと、何も変わらない
  await drag(page, nav(page, '音楽'), page.locator('.item').nth(1));
  expect(await names()).toEqual(last);
});

test('幅の狭い画面でも、絞り込みと並べ替えの欄が切れない', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  await expect(page.locator('.item').first()).toBeVisible();
  for (const width of [1100, 900]) {
    await page.setViewportSize({ width, height: 700 });
    for (const sort of ['自分の順番', '追加日の新しい順']) {
      await page.getByLabel('並べ替え', { exact: true }).selectOption({ label: sort });
      const over = await page.locator('.list').evaluate(list => {
        const right = list.getBoundingClientRect().right;
        return [...list.querySelectorAll('.tools select, .tools .hint')].filter(e => e.getBoundingClientRect().right > right).length;
      });
      expect(over, `${width}px ${sort}`).toBe(0);
    }
  }
  await page.screenshot({ path: 'test-results/narrow.png' });
});

test('選んだ並べ替えは、再読み込みしても残る', async ({ page }) => {
  await page.goto(libraryUrl(chrome));
  const sort = page.getByLabel('並べ替え', { exact: true });
  await sort.selectOption({ label: '題名順' });
  await page.reload();
  await expect(sort.locator('option:checked')).toHaveText('題名順');
  await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual(['動画その1', '動画その2', '動画その3']);
});
