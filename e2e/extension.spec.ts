import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { attachPanel, logIn, launch, libraryUrl, openPanel, panels, pressIcon, vid, type Chrome } from './extensionChrome.ts';

let chrome: Chrome, youtube: Page;
test.beforeEach(async () => { chrome = await launch(); youtube = chrome.context.pages()[0]!; });
test.afterEach(() => chrome.context.close());

test('横のパネルから追加と時刻メモができ、開いている整理ページに読み直しなしで出る', async () => {
  const library = await logIn(chrome);
  await youtube.bringToFront();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('まだライブラリにない動画です');
  await panel.click('ライブラリに追加');
  await expect.poll(panel.text).toContain('動画その1');
  await expect.poll(panel.time).toBe('01:15');
  await panel.write('ここが要点');
  await panel.enter();
  await expect.poll(() => panel.count('.mark')).toBe(1);
  await expect(library.locator('.item')).toContainText('動画その1');
  await library.locator('.item .open').click();
  await library.locator('.mark').hover();
  await expect(library.locator('.bubble')).toHaveText(/01:15.*ここが要点/);
  mkdirSync('test-results', { recursive: true });
  await panel.note('左右対称の分布。平均と中央値が一致する。');
  await expect.poll(panel.text).toContain('保存しました');
  await panel.shoot('test-results/panel.png');
  expect(await panel.overflow()).toBe(0);

  // ノートを書いている途中で少し戻しても、続きをそのまま書ける
  await panel.press('.skip button:first-of-type');
  await expect.poll(panel.time).toBe('01:10');
  expect(await panel.focused('.rich')).toBe(true);
  await panel.seconds('20');
  await panel.press('.skip button:last-of-type');
  await expect.poll(panel.time).toBe('01:30');
  await panel.shoot('test-results/panel-skip.png');

  await panel.press('.line'); // 線の真ん中。動画は10分
  await expect.poll(panel.time).toMatch(/^0(5:00|4:59)$/);
  expect(await youtube.evaluate(() => Math.round(document.querySelector('video')!.currentTime / 10))).toBe(30);
  await panel.press('.mark');
  await expect.poll(panel.text).toContain('ここが要点');
  await panel.shoot('test-results/panel-memo.png');
  expect(await panel.overflow()).toBe(0);
  await panel.click('この場面を見る');
  await expect.poll(panel.time).toBe('01:15');
  expect(await youtube.evaluate(() => document.querySelector('video')!.paused)).toBe(false);

  // 書いた直後でも、見ているタブのまま整理ページへ移ってパネルが閉じ、書いた文も残る。YouTubeとの往復でタブは増えない
  await library.close();
  const pages = chrome.context.pages().length;
  await panel.note('最後の一行。');
  await panel.click('整理ページ');
  await expect.poll(panel.isOpen).toBe(false);
  await expect(youtube).toHaveURL(libraryUrl(chrome));
  await expect(youtube.locator('.item')).toContainText('視聴中');
  await youtube.locator('.item .open').click();
  await expect(youtube.getByLabel('ノートの文章')).toHaveText(/左右対称.*最後の一行。/);
  await youtube.screenshot({ path: 'test-results/ext-after-close.png' });
  await youtube.getByRole('button', { name: 'YouTubeで見る' }).click();
  // 閉じる間際の再生位置から続きを見られる
  await expect(youtube).toHaveURL(`https://www.youtube.com/watch?v=${vid(1)}&t=75s`);
  const again = await attachPanel(chrome.cdp);
  await expect.poll(() => again.count('.mark')).toBe(1);
  await again.click('整理ページ');
  await expect.poll(again.isOpen).toBe(false);
  await expect(youtube.getByLabel('ノートの文章')).toHaveText(/最後の一行。/); // 選んでいた動画のまま
  expect(chrome.context.pages().length).toBe(pages);
});
test('ループのボタンで、区間を覚えて繰り返し、終わりから続ける。パネルを閉じるとやめる', async () => {
  const library = await logIn(chrome); await library.close();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  // 本当に再生できる、無音の60秒の音にする
  await youtube.evaluate(async () => {
    const rate = 8000, size = rate * 60, d = new DataView(new ArrayBuffer(44 + size));
    const text = (at: number, s: string) => [...s].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF'); d.setUint32(4, 36 + size, true); text(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, rate, true); d.setUint32(28, rate, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); text(36, 'data'); d.setUint32(40, size, true);
    new Uint8Array(d.buffer, 44).fill(128);
    const v = document.querySelector('video')!;
    v.muted = true; v.src = URL.createObjectURL(new Blob([d], { type: 'audio/wav' }));
    await new Promise(ok => { v.onloadedmetadata = ok; });
    v.currentTime = 20; await v.play();
  });
  const at = () => youtube.evaluate(() => document.querySelector('video')!.currentTime);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(panel.text).toContain('バッファ開始');
  await panel.press('.loop'); const from = await at();
  await expect.poll(panel.text).toContain('バッファ中');
  await youtube.waitForTimeout(2000);
  await panel.shoot('test-results/panel-buffering.png');
  await panel.press('.loop');
  await expect.poll(panel.text).toContain('ループ再生中');
  // 2周分ほど、細かく位置を見る
  const seen = await youtube.evaluate(async () => {
    const v = document.querySelector('video')!, seen: number[] = [];
    for (let i = 0; i < 250; i++) { seen.push(v.currentTime); await new Promise(ok => setTimeout(ok, 20)); }
    return seen;
  });
  const back = seen.filter((t, i) => i > 0 && t < seen[i - 1]! - 1).length, end = Math.max(...seen);
  expect(back).toBeGreaterThanOrEqual(1);
  expect(Math.min(...seen)).toBeGreaterThan(from - .5); expect(end).toBeLessThan(from + 4);
  await panel.shoot('test-results/panel-loop.png');
  expect(await panel.overflow()).toBe(0);
  await panel.press('.loop');
  await expect.poll(panel.text).toContain('バッファ開始');
  expect(await at()).toBeGreaterThan(end - .3);
  await expect.poll(at).toBeGreaterThan(end + 1);

  await panel.press('.loop'); await expect.poll(panel.text).toContain('バッファ中');
  await youtube.evaluate(() => { document.querySelector('video')!.currentTime += 25; }); await youtube.waitForTimeout(700);
  await panel.shoot('test-results/panel-buffering-wide.png');
  await panel.press('.loop');
  await expect.poll(panel.text).toContain('ループ再生中');
  await youtube.waitForTimeout(1000); await panel.shoot('test-results/panel-loop-wide.png');
  await pressIcon(chrome, youtube);
  await expect.poll(panel.isOpen).toBe(false);
  await youtube.waitForTimeout(300);
  const left = await at();
  await expect.poll(at).toBeGreaterThan(left + 2.5);
});
test('横のパネルで追加した動画を、その場でテーマに入れてタグを付けると、整理ページにも出る', async () => {
  const library = await logIn(chrome);
  await library.getByRole('button', { name: 'テーマを追加' }).click();
  await library.getByLabel('テーマの名前').fill('研究');
  await library.keyboard.press('Enter');
  await expect(library.getByRole('button', { name: /^研究 *0$/ })).toBeVisible();
  await youtube.bringToFront();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(() => panel.count('.tag-input')).toBe(1);
  await panel.shoot('test-results/panel-added.png');
  await panel.choose('テーマに入れる', '研究');
  await expect.poll(() => panel.count('.tag')).toBe(1);
  for (const [i, tag] of ['重要', '授業で使う'].entries()) {
    await panel.tag(tag); await panel.enter();
    await expect.poll(() => panel.count('.tag')).toBe(i + 2);
  }
  await panel.shoot('test-results/panel-labels.png');
  expect(await panel.overflow()).toBe(0);
  await expect(library.getByRole('button', { name: /^研究 *1$/ })).toBeVisible();
  await expect(library.locator('.item')).toContainText('#重要');
  // 新しいテーマも、メニューから作って入れられる
  await panel.choose('テーマに入れる', 'テーマを追加');
  await expect.poll(() => panel.count('dialog input')).toBe(1);
  await panel.name('統計');
  await panel.shoot('test-results/panel-new-theme.png');
  await panel.enter();
  await expect(library.getByRole('button', { name: /^統計 *1$/ })).toBeVisible();
  await expect.poll(() => panel.count('.tag')).toBe(4);
  expect(await panel.count('dialog')).toBe(0);
  // 整理ページの詳細でも、外して入れ直せる
  await library.bringToFront();
  await library.locator('.item .open').click();
  await library.getByRole('button', { name: 'テーマ「研究」から外す' }).click();
  await expect(library.getByRole('button', { name: /^研究 *0$/ })).toBeVisible();
  await library.screenshot({ path: 'test-results/ext-join-theme.png' });
  await library.getByLabel('テーマに入れる').selectOption('研究');
  await expect(library.getByRole('button', { name: /^研究 *1$/ })).toBeVisible();
  await library.locator('.item input').check();
  await library.getByLabel('入れるテーマ').selectOption('テーマを追加');
  await library.getByLabel('テーマの名前').fill('実験');
  await library.screenshot({ path: 'test-results/ext-new-theme.png' });
  await library.keyboard.press('Enter');
  await expect(library.getByRole('button', { name: /^実験 *1$/ })).toBeVisible();
});
test('パネルは押したタブだけに出て、隠れている間も自分のタブの動画だけを追い、書きかけとループを保つ', async () => {
  const library = await logIn(chrome); await library.close();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(() => panel.count('.compose')).toBe(1);
  await panel.write('書きかけのメモ');
  const looping = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('#movie_player')!.dataset.shiryoLoop?.split(' ')[0] ?? null);
  await panel.press('.loop'); await expect.poll(() => looping(youtube)).toBe(vid(1));

  // 別の動画のタブでは、押すまで出ない
  const other = await chrome.context.newPage();
  await other.goto(`https://www.youtube.com/watch?v=${vid(2)}`);
  await expect.poll(panel.visible).toBe(false);
  expect(await panels(chrome.cdp)).toHaveLength(1);
  await other.waitForTimeout(1500);
  expect(await panel.text()).toContain('動画その1'); // 見ているタブにつられない
  const second = await openPanel(chrome, other);
  await expect.poll(second.text).toContain('ライブラリに追加');
  expect(await second.visible()).toBe(true); expect(await panel.isOpen()).toBe(true);
  await second.click('ライブラリに追加');
  await expect.poll(second.text).toContain('動画その2');
  await second.press('.loop'); await expect.poll(() => looping(other)).toBe(vid(2));
  await other.evaluate(() => { document.querySelector('video')!.currentTime = 200; });
  await expect.poll(second.time).toBe('03:20');
  expect(await panel.time()).toBe('01:15');

  // 片方を閉じても、もう片方のパネルとループは残る
  await pressIcon(chrome, other);
  await expect.poll(second.isOpen).toBe(false);
  await expect.poll(() => looping(other)).toBeNull();
  expect(await panel.isOpen()).toBe(true); expect(await looping(youtube)).toBe(vid(1));
  await youtube.bringToFront();
  await expect.poll(panel.visible).toBe(true);
  expect(await panel.memo()).toBe('書きかけのメモ');
  await other.bringToFront();
  await expect.poll(panel.visible).toBe(false);
  await youtube.close(); // タブを閉じると、そのパネルも消える
  await expect.poll(() => panels(chrome.cdp)).toHaveLength(0);
});
test('動画でないページへ移ると案内に変わり、そこからも、同じタブで整理ページへ移る', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(2)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('模擬の動画');
  await youtube.goto('https://www.youtube.com/watch');
  await expect.poll(panel.text).toContain('YouTubeで動画を開くと');
  await panel.click('整理ページ');
  await expect(youtube.getByRole('heading', { name: '資料ライブラリ' })).toBeVisible();
  await expect.poll(panel.isOpen).toBe(false);
  expect(chrome.context.pages()).toHaveLength(1);
});
test('字幕を変えると動画ごとに覚え、次にパネルと一緒に開いたときに戻す', async () => {
  const library = await logIn(chrome);
  await library.close();
  const now = () => youtube.evaluate(() => { const p = document.querySelector('#movie_player') as any, t = p.getOption('captions', 'track'); return p.isSubtitlesOn() ? `${t.vss_id}>${t.translationLanguage?.languageCode ?? ''}` : 'off'; });
  const add = async (n: number) => {
    await youtube.goto(`https://www.youtube.com/watch?v=${vid(n)}`);
    const panel = await openPanel(chrome, youtube);
    await expect.poll(panel.text).toContain('ライブラリに追加');
    await panel.click('ライブラリに追加');
    await expect.poll(() => panel.count('.rich')).toBe(1);
    return panel;
  };
  const panel = await add(5);
  await youtube.getByRole('button', { name: '英語 (自動生成)' }).click();
  await youtube.getByRole('button', { name: '自動翻訳: 日本語' }).click();
  await youtube.waitForTimeout(1200);
  await panel.click('整理ページ');
  await expect.poll(panel.isOpen).toBe(false);

  // 別の動画では、YouTubeの覚えていた字幕のまま。そこで切っても、前の動画の字幕は変わらない
  const other = await add(6);
  await expect.poll(now).toBe('a.en>ja');
  await youtube.getByRole('button', { name: '字幕', exact: true }).click();
  await youtube.waitForTimeout(1200);
  await other.click('整理ページ');
  await expect.poll(other.isOpen).toBe(false);

  const open = async (n: number) => {
    await youtube.locator('.item .open', { hasText: `動画その${n}` }).click();
    await youtube.getByRole('button', { name: 'YouTubeで見る' }).click();
    await expect(youtube).toHaveURL(new RegExp(vid(n)));
    return attachPanel(chrome.cdp);
  };
  const again = await open(5);
  await expect.poll(now).toBe('a.en>ja');
  await youtube.waitForTimeout(1000); expect(await now()).toBe('a.en>ja'); // 開いた後にYouTubeが変えても戻す
  await again.click('整理ページ');
  await expect.poll(again.isOpen).toBe(false);
  await open(6);
  await expect.poll(now).toBe('off');
  await youtube.waitForTimeout(1000); expect(await now()).toBe('off');
});
test('横のパネルから、その場でログインして追加できる', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(1)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(panel.text).toContain('Googleへのログインが必要です');
  await panel.shoot('test-results/panel-login.png');
  await panel.click('Googleでログイン');
  await expect.poll(() => panel.count('.compose')).toBe(1);
  expect(await panel.text()).toContain('動画その1');
});
test('YouTubeの情報を1日1回更新する予約が入り、画面を閉じていても、ログインの許可で取り直す', async () => {
  const library = await logIn(chrome);
  await library.getByRole('button', { name: 'URLを追加' }).click();
  await library.getByLabel('動画またはプレイリストのURL').fill(`https://youtu.be/${vid(1)}`);
  await library.getByRole('button', { name: '追加', exact: true }).click();
  await expect(library.locator('.item')).toContainText('動画その1');
  await library.close();
  const worker = chrome.context.serviceWorkers()[0] ?? await chrome.context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await (globalThis as any).chrome.alarms.get('refresh'))?.periodInMinutes)).toBe(1440);
  /** 読み取ってからの日数。daysを渡すと、その日数だけ前にする */
  const age = (days?: number) => worker.evaluate(async days => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('library'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const meta = db.transaction('meta', 'readwrite').objectStore('meta');
    const m = await new Promise<any>(ok => { meta.get(1).onsuccess = e => ok((e.target as IDBRequest).result); });
    if (days) await new Promise<void>(ok => { meta.put({ ...m, fetchedAt: new Date(Date.now() - days * 86_400_000).toISOString() }).onsuccess = () => ok(); });
    db.close();
    return days ?? Math.round((Date.now() - Date.parse(m.fetchedAt)) / 86_400_000);
  }, days);
  await age(26);
  expect(await age()).toBe(26);
  await worker.evaluate(() => (globalThis as any).chrome.alarms.create('refresh', { when: Date.now() }));
  await expect.poll(age.bind(null, undefined), { timeout: 15_000 }).toBe(0);
});
test('パネルで押した画像は、別の窓で大きく開いて書き込める。書きかけのメモは、パネルが閉じても残る', async () => {
  const library = await logIn(chrome);
  await library.close();
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(3)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('ライブラリに追加');
  await panel.click('ライブラリに追加');
  await expect.poll(() => panel.count('.rich')).toBe(1);
  await panel.note('図の前の文');
  await panel.paste();
  await expect.poll(() => panel.count('.note figure')).toBe(1);
  for (const n of [2, 3]) { await panel.paste(); await expect.poll(() => panel.count('.note figure')).toBe(n); }
  expect(await panel.overflow()).toBe(0);
  const pages = chrome.context.pages().length;
  const opened = chrome.context.waitForEvent('page');
  await panel.press('.node-picture + .node-picture .pic');
  const scrolled = await panel.scrolled();
  expect(scrolled).toBeGreaterThan(0);
  expect(await panel.reachable('.to-library')).toBe(true); // 下へスクロールしても、上に残る
  await panel.shoot('test-results/panel-scrolled.png');
  const big = await opened;
  await expect(big.locator('.canvas img')).toBeVisible();
  const kind = () => big.evaluate(async () => (await (globalThis as any).chrome.windows.getCurrent()).type);
  expect(await kind()).toBe('popup');
  await big.waitForTimeout(450); // 開いた直後の1回は、ダブルクリックの続きとして描かない
  const r = (await big.locator('.canvas').boundingBox())!;
  expect(r.width).toBeGreaterThan(700);
  const draw = async (y: number) => {
    await big.mouse.move(r.x + r.width * .2, r.y + r.height * y); await big.mouse.down();
    await big.mouse.move(r.x + r.width * .8, r.y + r.height * y, { steps: 5 }); await big.mouse.up();
  };
  await draw(.3);
  await expect.poll(() => panel.count('.pic .ink path')).toBe(1); // 閉じる前でも、パネルに出る
  await big.waitForTimeout(700); // 作り直しが落ち着くまで
  expect(await panel.scrolled()).toBe(scrolled); // 見ていた所は動かない
  await big.screenshot({ path: 'test-results/picture-window.png' });
  await big.evaluate(() => { (window as any).before = true; });
  await panel.press('.node-picture + .node-picture .pic'); // もう一度押しても、窓は増えない
  await expect.poll(() => big.evaluate(() => 'before' in window).catch(() => true)).toBe(false); // 同じ窓で開き直し終わるまで待つ
  await expect(big.locator('.canvas path')).toHaveCount(1);
  expect(chrome.context.pages().length).toBe(pages + 1);
  await big.waitForTimeout(500);
  await draw(.6);
  const closed = big.waitForEvent('close');
  await big.getByRole('button', { name: '完了' }).click().catch(() => {}); // 押すと窓ごと閉じる
  await closed;
  await expect.poll(() => panel.count('.pic .ink path')).toBe(2);
  expect(chrome.context.pages().length).toBe(pages);
  const long = Array(12).fill('途中のメモ').join('\n'); // 欄が一番高くなる長さ
  await panel.write(long);
  await panel.note('図の後の文');
  // 一番下までスクロールしても、戻る、進む、メモの欄、線、ループのボタンが上に残る
  await panel.toBottom();
  for (const part of ['.to-library', '.skip', '.compose', '.playhead', '.loop']) expect.soft(await panel.covered(part), part).toBe(false);
  await panel.shoot('test-results/panel-bottom.png');
  // 上へカーソルを動かしていっても、残っている帯に隠れない
  for (let i = 0; i < 12; i++) await panel.key('ArrowUp');
  expect(await panel.caretBelow('.memo')).toBeGreaterThanOrEqual(0);
  await expect.poll(panel.text).toContain('保存しました');
  await panel.shoot('test-results/panel-image.png');
  await panel.click('整理ページ');
  await expect.poll(panel.isOpen).toBe(false);
  await youtube.goBack();
  const again = await openPanel(chrome, youtube);
  await expect.poll(() => again.count('.pic .ink path')).toBe(2);
  expect(await again.noteText()).toMatch(/図の前の文[^]*図の後の文/);
  expect(await again.memo()).toBe(long);
});
test('アイコンを押すと、動画ではパネルが開閉し、それ以外では同じタブで整理ページが出る', async () => {
  await youtube.goto(`https://www.youtube.com/watch?v=${vid(4)}`);
  const panel = await openPanel(chrome, youtube);
  await expect.poll(panel.text).toContain('模擬の動画');
  await pressIcon(chrome, youtube);
  await expect.poll(panel.isOpen).toBe(false);
  const again = await openPanel(chrome, youtube);
  await expect.poll(again.text).toContain('模擬の動画'); // 開く途中では、アイコンの知らせを受け取れない

  await youtube.goto('https://www.youtube.com/watch'); // 個別の動画ではないページ
  await pressIcon(chrome, youtube);
  await expect(youtube).toHaveURL(libraryUrl(chrome));
  await expect.poll(again.isOpen).toBe(false);

  await youtube.evaluate(() => { document.title = '読み直していない'; });
  await pressIcon(chrome, youtube);
  await youtube.waitForTimeout(500);
  expect(await youtube.title()).toBe('読み直していない');

  await youtube.goto('about:blank'); // YouTubeのほか
  await pressIcon(chrome, youtube);
  await expect(youtube.getByRole('heading', { name: '資料ライブラリ' })).toBeVisible();
  expect(await panels(chrome.cdp)).toHaveLength(0);
  expect(chrome.context.pages()).toHaveLength(1);
});
