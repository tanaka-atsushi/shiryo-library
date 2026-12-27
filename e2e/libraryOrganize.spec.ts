import { enterKey, launch, libraryUrl, type Chrome } from './extensionChrome.ts';
import { test as base } from './fixtures.ts';
import { organizing } from './organizing.ts';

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
test.beforeAll(async () => { chrome = await launch(); await (await enterKey(chrome)).close(); });
test.afterAll(() => chrome.context.close());
organizing(test, () => libraryUrl(chrome));
