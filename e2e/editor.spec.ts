import { expect, test, type Locator, type Page } from '@playwright/test';
import { launch, libraryUrl, openNote, vid, type Chrome } from './extensionChrome.ts';

// 学びノートの書き心地。1つの流れの中で続けて確かめ、だめなものはまとめて出す
let chrome: Chrome;
test.beforeEach(async () => { chrome = await launch(); });
test.afterEach(() => chrome.context.close());

const ok = (name: string, v: unknown, extra: unknown = '') => expect.soft(!!v, `${name} ${extra}`).toBe(true);
async function open() {
  const page = await openNote(chrome), errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const ui = page.locator('.editor'), ed = page.getByLabel('ノートの文章');
  return {
    page, ui, ed, errors,
    /** 画像を除いた中身 */
    html: () => ed.evaluate(e => { const c = e.cloneNode(true) as HTMLElement; c.querySelectorAll('figure').forEach(f => f.replaceWith('[IMG]')); return c.innerHTML; }),
    /** 横のパネルと同じ幅にする */
    narrow: (on: boolean) => ui.evaluate((e, on) => { (e as HTMLElement).style.width = on ? '312px' : ''; }, on),
  };
}
const paste = (ed: Locator, d: { html?: string; text?: string; images?: number }) => ed.evaluate(async (e, d) => {
  const t = new DataTransfer();
  if (d.html) t.setData('text/html', d.html);
  if (d.text) t.setData('text/plain', d.text);
  for (let i = 0; i < (d.images ?? 0); i++) {
    const c = new OffscreenCanvas(200, 100 + i * 50); c.getContext('2d')!.fillRect(0, 0, 50, 50);
    t.items.add(new File([await c.convertToBlob()], `${i}.png`, { type: 'image/png' }));
  }
  e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
}, d);
/** 画面の中での位置と大きさ */
const boxOf = async (x: Locator) => (await x.boundingBox())!;
const wipe = async (page: Page, ed: Locator) => { await ed.focus(); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); };

test('太字、箇条書き、見出し、日本語の変換、取り消し', async () => {
  const { page, ui, ed, html, narrow, errors } = await open();
  await ed.click(); await page.keyboard.type('投げる前の姿勢'); await page.keyboard.press('Enter'); await page.keyboard.type('- 脇を締める');
  await paste(ed, { images: 1 }); await page.locator('.pic img').evaluate((i: HTMLImageElement) => i.decode());
  await page.screenshot({ path: 'test-results/editor-wide.png' });
  await narrow(true);
  await page.screenshot({ path: 'test-results/editor-narrow.png' });
  await page.locator('.pic').click(); await page.waitForTimeout(100); await page.screenshot({ path: 'test-results/editor-viewer.png' }); await page.keyboard.press('Escape');
  ok('横にはみ出さない', await page.locator('.editor').evaluate(e => e.scrollWidth <= e.clientWidth));
  await narrow(false);
  await wipe(page, ed);
  ok('全部消すと案内文', /is-editor-empty/.test(await html()) && !/IMG/.test(await html()), await html());
  await page.keyboard.type('abc ');
  await page.keyboard.press('Control+b'); await page.keyboard.type('bold'); await page.keyboard.press('Control+b'); await page.keyboard.type(' x');
  ok('Ctrl+B', /abc <strong>bold<\/strong> x/.test(await html()), await html());
  await page.keyboard.press('Enter'); await page.keyboard.type('- one'); await page.keyboard.press('Enter'); await page.keyboard.type('two');
  ok('「- 」で箇条書き', /<ul.*one.*two/.test(await html()), await html());
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await ui.getByRole('button', { name: '見出し' }).click(); await page.keyboard.type('head');
  ok('見出し', /<h3>head<\/h3>/.test(await html()), await html());
  await page.keyboard.press('Enter');
  // 日本語の変換
  const cdp = await page.context().newCDPSession(page);
  await ui.getByRole('button', { name: '太字' }).click();
  for (const t of ['わ', 'わき', 'わきを', '脇を']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await cdp.send('Input.insertText', { text: '脇を' });
  for (const t of ['し', 'しめ', '締め']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await cdp.send('Input.insertText', { text: '締める' });
  ok('太字のまま日本語の変換', /<strong>脇を締める<\/strong>/.test(await html()), await html());
  await page.keyboard.press('Control+z');
  ok('Ctrl+Z', !/脇を締める/.test(await html()), await html());
  await page.keyboard.press('Control+y');
  ok('Ctrl+Y', /脇を締める/.test(await html()), await html());
  expect(errors).toEqual([]);
});
test('リンクを付け、変え、外せる', async () => {
  const { page, ui, ed, html, narrow, errors } = await open();
  await wipe(page, ed);
  await page.keyboard.type('see https://example.com/a next');
  ok('URLを打つとリンク', /<a[^>]*href="https:\/\/example.com\/a"[^>]*>https:\/\/example.com\/a<\/a> next/.test(await html()), await html());
  await wipe(page, ed);
  await page.keyboard.type('node.js is'); ok('node.js はリンクにしない', !/<a/.test(await html()), await html());
  await wipe(page, ed);
  await page.keyboard.type('foo word'); await page.keyboard.press('Control+Shift+ArrowLeft'); await page.keyboard.press('Control+k');
  const url = ui.getByRole('textbox', { name: 'リンク先' });
  ok('Ctrl+Kで欄に移る', await url.evaluate(e => e === document.activeElement));
  ok('選んだ文字が見える', await ed.locator('.selection').innerText() === 'word');
  await page.screenshot({ path: 'test-results/editor-link.png' });
  await page.keyboard.type('javascript:alert(1)'); await page.keyboard.press('Enter');
  ok('危ないリンクは断る', await ui.getByRole('alert').isVisible() && !/<a/.test(await html()));
  await url.fill('example.com/x'); await page.keyboard.press('Enter'); await page.keyboard.type(' tail');
  ok('選んだ文字にリンク、続きは普通の文字', /foo <a[^>]*href="https:\/\/example.com\/x"[^>]*>word<\/a> tail/.test(await html()), await html());
  await ed.locator('a').click();
  { const a = await boxOf(ed.locator('a')), b = await boxOf(page.locator('.link-popup')); ok('リンクのすぐ下に出る', Math.abs(a.x - b.x) < 3 && b.y >= a.y + a.height - 4 && b.y - a.y - a.height < 14, JSON.stringify([a, b])); }
  await page.screenshot({ path: 'test-results/editor-link2.png' });
  ok('リンク先が出る', await page.locator('.link-info .go').innerText() === 'https://example.com/x');
  await ui.getByRole('button', { name: '変更' }).click(); ok('変更の欄に、今の文字とリンクが入る', await ui.getByRole('textbox', { name: '表示する文字' }).inputValue() === 'word' && await url.inputValue() === 'https://example.com/x'); await url.fill('https://example.org'); await page.keyboard.press('Enter');
  ok('リンク先の変更', /href="https:\/\/example.org\/"[^>]*>word</.test(await html()), await html());
  await ed.locator('a').click(); await ui.getByRole('button', { name: '削除' }).click();
  ok('外した後に文字が選ばれたままにならない', await page.evaluate(() => getSelection()!.isCollapsed));
  ok('リンクを外す', !/<a/.test(await html()) && /foo word tail/.test(await html()), await html());
  await page.keyboard.press('Control+End'); await page.waitForTimeout(100); ok('リンクから離れると消える', await page.locator('.link-popup').count() === 0); await ui.getByRole('button', { name: 'リンク', exact: true }).click();
  await ui.getByRole('textbox', { name: '表示する文字' }).fill('解説'); await url.fill('https://example.com'); await page.keyboard.press('Enter'); await page.keyboard.type('。');
  ok('文字ごとリンクを足す', /<a[^>]*>解説<\/a>。/.test(await html()), await html());
  await ed.locator('a').click(); await ui.getByRole('button', { name: '変更' }).click(); await ui.getByRole('textbox', { name: '表示する文字' }).fill('説明書'); await page.keyboard.press('Enter');
  ok('表示する文字の変更', /<a[^>]*>説明書<\/a>。/.test(await html()), await html());
  await narrow(true); await ed.locator('a').click(); await page.waitForTimeout(50);
  ok('狭い幅でもリンクの窓がはみ出さない', await page.locator('.editor').evaluate(e => e.scrollWidth <= e.clientWidth)); await page.screenshot({ path: 'test-results/editor-link3.png' });
  await narrow(false);
  await wipe(page, ed);
  await paste(ed, { html: '<h2 style="color:red">題</h2><p><span style="color:red;font-size:40px">赤い</span><b>太い</b><a href="https://example.com/">先</a><a href="javascript:alert(1)">悪</a></p><img src="https://example.com/x.png"><table><tr><td>表</td></tr></table>', text: 'x' });
  const h = await html();
  ok('貼り付けは色や大きさを捨てる', !/style=|color|<img|javascript/.test(h) && /<strong>太い<\/strong>/.test(h) && /href="https:\/\/example.com\/"/.test(h) && /悪/.test(h) && /表/.test(h), h);
  expect(errors).toEqual([]);
});
test('画像を貼り、大きく開いて書き込み、動かし、消せる', async () => {
  const { page, ui, ed, html, errors } = await open();
  const n = () => ed.locator('figure').count();
  await wipe(page, ed);
  await page.keyboard.type('beforeafter'); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await paste(ed, { images: 2 }); await ed.locator('figure').nth(1).waitFor();
  await page.keyboard.type('NEXT');
  ok('文の途中に2枚、続けて書ける', /before<\/p>.*\[IMG\].*\[IMG\].*<p>NEXTafter/.test(await html()), await html());
  await paste(ed, { images: 1, text: '表の文字' });
  ok('文字と画像の両方なら文字', await n() === 2 && /NEXT表の文字/.test(await html()), await html());
  ok('画像の下に欄やボタンがない', await ed.locator('figure input, figure button').count() === 0);
  // クリックで大きく開き、すぐ書き込める
  const pic = (i: number) => ed.locator('.pic').nth(i), view = page.getByRole('dialog'), canvas = view.locator('.canvas'), lines = (i: number) => pic(i).locator('svg.ink path').count();
  await page.setViewportSize({ width: 1200, height: 800 });
  const small = await boxOf(pic(0));
  await pic(0).dblclick(); await view.waitFor();
  ok('ダブルクリックで開いても点が付かない', await canvas.locator('path').count() === 0);
  await page.waitForTimeout(450);
  const box = await boxOf(canvas), area = await boxOf(view.locator('.area'));
  ok('大きく出て、画面に収まる', box.width > small.width * 1.4 && box.width <= area.width + 1 && box.height <= area.height + 1, JSON.stringify([small, box, area]));
  const drag = async (x1: number, y1: number, x2: number, y2: number) => { await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 6 }); await page.mouse.up(); };
  await drag(box.x + 50, box.y + 50, box.x + 250, box.y + 90);
  ok('開いてすぐマーカーを引ける', await canvas.locator('path.marker').count() === 1);
  // 指した所を中心に拡大する
  const spot = { x: box.x + box.width * .25, y: box.y + box.height * .25 };
  await page.mouse.move(spot.x, spot.y); await page.keyboard.down('Control'); await page.mouse.wheel(0, -500); await page.keyboard.up('Control'); await page.waitForTimeout(150);
  const big = await boxOf(canvas);
  ok('Ctrl+ホイールで拡大', big.width > box.width * 2);
  ok('指した所が動かない', Math.abs((spot.x - big.x) / big.width - .25) < .01 && Math.abs((spot.y - big.y) / big.height - .25) < .01, JSON.stringify([spot, big]));
  await view.getByRole('button', { name: 'ペン' }).click(); await drag(spot.x, spot.y, spot.x + 100, spot.y);
  const d = (await canvas.locator('path.pen').getAttribute('d'))!, [px, py] = d.slice(1).split('L')[0].split(' ').map(Number);
  ok('拡大中も、指した所に線が付く', Math.abs(px - 250) < 4 && Math.abs(py / (1000 * box.height / box.width) - .25) < .01, d);
  await page.screenshot({ path: 'test-results/editor-zoom.png' });
  await view.getByRole('button', { name: '動かす' }).click(); await drag(spot.x + 200, spot.y + 200, spot.x + 100, spot.y + 150);
  const moved = await boxOf(canvas); ok('つかんで動かせる', Math.abs(big.x - moved.x - 100) < 3 && Math.abs(big.y - moved.y - 50) < 3 && await canvas.locator('path').count() === 2, JSON.stringify([big, moved]));
  await view.getByRole('button', { name: /倍/ }).click(); await page.waitForTimeout(100);
  ok('全体に戻る', Math.abs((await boxOf(canvas)).width - box.width) < 1);
  await page.keyboard.press('Control+z'); ok('書き込みの取り消し', await canvas.locator('path').count() === 1);
  await page.keyboard.press('Escape'); await view.waitFor({ state: 'hidden' });
  ok('Escで閉じても書き込みが残る', await lines(0) === 1 && await n() === 2);
  await page.keyboard.type('Z');
  ok('閉じて文字を打っても画像は残る', await n() === 2 && /Z/.test(await html()), await html());
  await page.keyboard.press('Backspace'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await view.waitFor();
  ok('矢印で選んでEnterで開く', await canvas.locator('path').count() === 1);
  await view.getByRole('button', { name: '完了' }).click(); await page.keyboard.press('Delete');
  ok('閉じてDeleteで消す', await n() === 1); await page.keyboard.press('Control+z');
  ok('戻すと書き込みも戻る', await n() === 2 && await lines(0) === 1);
  await pic(1).click(); await view.getByRole('button', { name: '画像を削除' }).click();
  ok('大きい画面から消す', await n() === 1 && await view.count() === 0); await page.keyboard.press('Control+z'); ok('それも戻せる', await n() === 2);
  // 移動。画面を本物の窓より大きくすると、Playwrightのドラッグが届かない
  const files = () => ed.locator('figure .pic').evaluateAll(e => e.map(x => Math.round(x.clientHeight)));
  const before = await files();
  await ed.locator('.pic').first().dragTo(ed.getByText('NEXT'), { targetPosition: { x: 5, y: 25 } });
  ok('画像をドラッグで動かす（増えない）', await n() === 2 && JSON.stringify(await files()) === JSON.stringify(before.reverse()), JSON.stringify([before, await files(), await html()]));
  await page.screenshot({ path: 'test-results/editor-pictures.png', fullPage: true });
  // コピーして貼る
  await pic(0).click(); await view.waitFor(); await page.keyboard.press('Escape'); await view.waitFor({ state: 'hidden' }); await page.waitForTimeout(150); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+End'); await page.keyboard.press('Control+v');
  await page.waitForTimeout(300); ok('画像のコピーと貼り付け', await n() === 3, String(await n()));
  // ファイルを落とす
  await ed.evaluate(async e => {
    const c = new OffscreenCanvas(100, 100); c.getContext('2d')!.fillRect(0, 0, 9, 9);
    const t = new DataTransfer(); t.items.add(new File([await c.convertToBlob()], 'a.png', { type: 'image/png' }));
    e.querySelector('p')!.scrollIntoView(); const r = e.querySelector('p')!.getBoundingClientRect();
    e.querySelector('p')!.dispatchEvent(new DragEvent('drop', { dataTransfer: t, clientX: r.x + 5, clientY: r.y + 5, bubbles: true, cancelable: true }));
  }); await page.waitForTimeout(300); ok('画像ファイルを落とす', await n() === 4, String(await n()));
  await page.locator('input[type=file]').setInputFiles({ name: 'a.bmp', mimeType: 'image/bmp', buffer: Buffer.from('x') });
  ok('使えない画像は知らせる', await ui.getByRole('alert').isVisible());
  expect(errors).toEqual([]);
});
test('Tabの字下げ。リストの中でも下がる', async () => {
  const { page, ui, ed, html, errors } = await open();
  const k = async (...keys: string[]) => { for (const x of keys) await page.keyboard.press(x); };
  const type = (t: string) => page.keyboard.type(t);
  /** 行ごとの、左端からの下がり具合（px） */
  const lefts = () => ed.evaluate(e => { const x0 = e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft); return [...e.querySelectorAll('p,h3')].filter(p => p.textContent).map(p => `${p.textContent.replaceAll('\t', '→')}:${Math.round(p.getBoundingClientRect().left - x0)}`).join(' '); });
  const is = async (name: string, want: string) => { const got = await lefts(); ok(name, got === want, `${got} / ${await html()}`); };
  await wipe(page, ed);
  await type('a'); await k('Home', 'Tab', 'Tab', 'End'); await is('行の頭のTabで字下げ', 'a:60');
  await k('Enter'); await type('b'); await is('次の行も同じ字下げ', 'a:60 b:60');
  await k('Shift+Tab'); await is('Shift+Tabで戻す', 'a:60 b:30');
  await k('Home', 'Backspace'); await is('行の頭のBackspaceで戻す', 'a:60 b:0');
  await k('Shift+Tab'); await is('これ以上戻らない', 'a:60 b:0');
  await k('End', 'Tab'); await type('c'); await is('文の途中のTabは間を空ける', 'a:60 b→c:0');
  await k('Control+a', 'Tab'); await is('まとめて字下げ', 'a:90 b→c:30');
  await k('Control+z'); await is('まとめて取り消し', 'a:60 b→c:0');
  await k('Control+c', 'Control+End', 'Enter', 'Control+v');
  await page.waitForTimeout(200); ok('コピーしても字下げとTabが残る', /a:60 b→c:0/.test(await lefts()) && (await lefts()).split('a:60').length === 3, await lefts());
  for (const [mark, name] of [['- ', '箇条書き'], ['1. ', '番号付き']]) {
    await wipe(page, ed); await type(mark + 'one'); await k('Enter'); await type('two'); await k('Enter'); await type('three');
    await is(`${name}`, 'one:24 two:24 three:24');
    await k('Tab'); await is(`${name}: 文末でもTabで1段下がる`, 'one:24 two:24 three:48');
    await k('Shift+Tab'); await is(`${name}: Shift+Tabで戻る`, 'one:24 two:24 three:24');
    await k('Shift+Tab'); await is(`${name}: 戻しすぎてもリストのまま`, 'one:24 two:24 three:24');
    await k('ArrowUp', 'Tab', 'ArrowDown', 'Tab', 'Tab'); await is(`${name}: 2段の入れ子`, 'one:24 two:48 three:72');
    await k('Tab'); ok(`${name}: 先頭の項目でもTabが欄の外へ出ない`, await ed.evaluate(e => e === document.activeElement));
    await k('Shift+Tab'); await is(`${name}: 下げた分だけ戻る`, 'one:24 two:48 three:72');
    await k('Control+Home', 'Tab'); await is(`${name}: 先頭のTabはリストごと`, 'one:54 two:78 three:102');
    await k('Shift+Tab'); await is(`${name}: リストごと戻る`, 'one:24 two:48 three:72');
  }
  await page.screenshot({ path: 'test-results/editor-tabs.png' });
  await wipe(page, ed); await type('x'); await k('Home', 'Tab'); await type('- '); await is('字下げした文をリストに変える', 'x:54');
  await k('Shift+Tab'); await is('変えた後も戻せる', 'x:24');
  await wipe(page, ed); await type('x'); await k('Home');
  await ui.getByRole('button', { name: '字下げ', exact: true }).click(); await is('字下げのボタン', 'x:30');
  await ui.getByRole('button', { name: '見出し' }).click(); await is('見出しにしても字下げが残る', 'x:30');
  await ui.getByRole('button', { name: '字下げを戻す' }).click(); await is('戻すボタン', 'x:0');
  await k('Escape', 'Tab'); ok('EscのあとのTabは次へ移る', await ed.evaluate(e => e !== document.activeElement));
  expect(errors).toEqual([]);
});
test('文字の色、大きさ、書体、そろえ方、引用', async () => {
  const { page, ui, ed, html, narrow, errors } = await open();
  const b = (name: string, exact = true) => ui.getByRole('button', { name, exact });
  /** その文字に、実際に効いている見た目 */
  const css = (text: string, prop: 'color' | 'backgroundColor' | 'fontSize' | 'fontFamily' | 'textAlign') => ed.evaluate((e, [text, prop]) => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (w.currentNode.textContent!.includes(text)) return getComputedStyle(w.currentNode.parentElement!)[prop];
    return '';
  }, [text, prop] as const);
  const start = async () => { await wipe(page, ed); await page.keyboard.type('one two'); await page.keyboard.press('Control+Shift+ArrowLeft'); await page.waitForTimeout(60); };
  const group = (name: string) => ui.getByRole('group', { name, exact: true });
  await start();
  await b('文字の色').click(); await page.screenshot({ path: 'test-results/editor-colors.png' }); await group('文字の色').last().getByRole('button', { name: '中くらいの赤' }).click();
  ok('文字の色', await css('two', 'color') === 'rgb(204, 0, 0)' && await css('one', 'color') !== 'rgb(204, 0, 0)', await html());
  await b('文字の色').click(); await group('背景の色').getByRole('button', { name: 'うすい黄' }).click();
  ok('背景の色を足しても、文字の色が残る', await css('two', 'backgroundColor') === 'rgb(255, 242, 204)' && await css('two', 'color') === 'rgb(204, 0, 0)', await html());
  const size = async () => parseFloat(await css('two', 'fontSize')), normal = await size();
  await b('文字を小さく').click(); ok('1回押すだけで小さくなる', await size() < normal, await html());
  await b('文字を大きく').click(); ok('押した分だけ戻る', await size() === normal, await html());
  await b('文字を大きく').click(); const large = await size(); await b('文字を大きく').click(); ok('押すたびに大きくなる', large > normal && await size() > large, await html());
  const up = await boxOf(b('文字を大きく')); for (let i = 0; i < 20; i++) await page.mouse.click(up.x + up.width / 2, up.y + up.height / 2);
  ok('一番大きいところで押しても、選んだ文字とカーソルを失わない', await size() === normal * 3 && await ed.evaluate(e => e === document.activeElement && getSelection()!.toString() === 'two'), await html());
  await b('書体').click(); await page.screenshot({ path: 'test-results/editor-fonts.png' }); await b('明朝').click();
  ok('書体', /Mincho/.test(await css('two', 'fontFamily')), await html());
  ok('ボタンに今の書体が出る', await b('書体').innerText() === '明朝');
  await b('取り消し線').click(); ok('取り消し線', /<s>/.test(await html()), await html());
  await page.screenshot({ path: 'test-results/editor-looks.png' });
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await b('書式をクリア').click(); await page.keyboard.press('Control+v'); await page.waitForTimeout(150);
  ok('コピーしても見た目が残る', (await html()).split('data-color="#cc0000"').length === 3, await html());
  await page.keyboard.press('Control+a'); await b('書式をクリア').click();
  ok('書式をクリア', !/<span|<s>|style/.test(await html()) && /one two/.test(await html()), await html());
  await page.keyboard.press('Control+z'); ok('クリアも一度で戻せる', /data-color/.test(await html()) && /<s>/.test(await html()), await html());
  await start(); await b('文字の色').click(); await group('文字の色').last().getByRole('button', { name: '中くらいの赤' }).click();
  await b('文字の色').click(); await b('文字の色を標準に戻す').click(); ok('色を標準に戻すと跡が残らない', !/<span/.test(await html()), await html());
  await wipe(page, ed); await b('文字の色').click(); await group('文字の色').last().getByRole('button', { name: '中くらいの青' }).click();
  await page.keyboard.type('blue'); await page.keyboard.press('Enter'); await page.keyboard.type('next');
  ok('これから打つ文字の色。次の行にも続く', await css('blue', 'color') === 'rgb(61, 133, 198)' && await css('next', 'color') === 'rgb(61, 133, 198)', await html());
  await b('書体').click(); await page.keyboard.press('Escape'); ok('Escで一覧を閉じる', await b('明朝').count() === 0);
  await b('文字をそろえる').click(); await b('中央にそろえる').click(); ok('中央にそろえる', await css('next', 'textAlign') === 'center' && await css('blue', 'textAlign') !== 'center', await html());
  await page.keyboard.press('Control+Shift+e'); await page.keyboard.press('Control+Shift+l'); ok('左に戻す', !/data-align/.test(await html()), await html());
  await b('引用').click(); ok('引用', /<blockquote><p[^>]*>.*next/.test(await html()), await html());
  await page.keyboard.press('Home'); await page.keyboard.press('Tab'); ok('引用の中でも字下げ', /<blockquote><p[^>]*data-indent="1"/.test(await html()), await html());
  await b('引用').click(); ok('引用をやめる', !/blockquote/.test(await html()), await html());
  // 狭い幅
  await narrow(true); ok('狭い幅では絞る', !await b('引用').isVisible() && await b('太字').isVisible()); ok('大きさのボタンは、狭い幅でもすぐ押せる', await b('文字を大きく').isVisible() && await b('文字を小さく').isVisible()); await page.screenshot({ path: 'test-results/editor-narrow2.png' });
  await b('ほかの書式').click(); ok('押すと全部出る', await b('引用').isVisible() && await b('書体').isVisible());
  await b('文字の色').click();
  const e = await boxOf(page.locator('.editor')), m = await boxOf(page.locator('.panel-menu'));
  ok('狭い幅でも色の一覧がはみ出さない', m.x >= e.x && m.x + m.width <= e.x + e.width, JSON.stringify([e, m])); await page.screenshot({ path: 'test-results/editor-narrow3.png' });
  expect(errors).toEqual([]);
});

test('リンクは同じタブで開き、書いた直後の文も残る', async () => {
  const { page, ui, ed } = await open(), url = `https://www.youtube.com/watch?v=${vid(2)}`;
  const tabs = chrome.context.pages().length;
  await ed.click(); await page.keyboard.type(`${url} 続きの文`);
  await ed.locator('a').click(); await ui.locator('.link-info .go').click();
  await expect(page).toHaveURL(url);
  expect(chrome.context.pages().length).toBe(tabs);
  await page.goBack();
  await expect(ed).toHaveText(`${url} 続きの文`);
});
test('書式のない頃のノートを、画像の説明や書き込みごと引き継ぐ', async () => {
  const page = await chrome.context.newPage();
  await page.goto(`chrome-extension://${chrome.id}/manifest.json`); // 保存を開かないページ
  // 裏の更新が、起動してすぐに今の版で開く。それが済んでから、前の版で作り直す
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBe(1);
  await page.evaluate(async youtubeId => {
    const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
    await wait(indexedDB.deleteDatabase('library'));
    const r = indexedDB.open('library', 1);
    r.onupgradeneeded = () => {
      const db = r.result, at = '2026-12-01T00:00:00.000Z';
      const videos = db.createObjectStore('videos', { keyPath: 'id', autoIncrement: true });
      videos.createIndex('youtubeId', 'youtubeId', { unique: true }); videos.createIndex('position', 'position');
      db.createObjectStore('meta', { keyPath: 'videoId' });
      db.createObjectStore('themes', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('themeVideos', { keyPath: ['themeId', 'videoId'] }).createIndex('videoId', 'videoId');
      db.createObjectStore('memos', { keyPath: 'id', autoIncrement: true }).createIndex('videoId', 'videoId');
      const notes = db.createObjectStore('notes', { keyPath: 'videoId' });
      db.createObjectStore('images', { keyPath: 'file' });
      db.createObjectStore('state');
      videos.put({ id: 1, youtubeId, sourceUrl: `https://www.youtube.com/watch?v=${youtubeId}`, customName: '前からの動画', status: 'watching', positionSec: 0, unavailable: false, createdAt: at, tags: [], hasNote: true, position: 1 });
      notes.put({ videoId: 1, rev: 4, updatedAt: at, blocks: [
        { id: 'a', kind: 'text', text: '一行目\n二行目' },
        { id: 'b', kind: 'image', file: '00000001-0000-4000-8000-000000000000.png', ratio: .5, timeSec: 75, caption: '図の説明', ink: [{ tool: 'pen', color: '#e0263c', width: 6, points: [[100, 100], [500, 300]] }] },
        { id: 'c', kind: 'text', text: '' }] });
    };
    (await wait(r)).close();
  }, vid(1));
  await page.goto(libraryUrl(chrome));
  await page.locator('.item .open').click();
  await expect(page.locator('.detail h2')).toHaveText(/watch\?v=/); // 前に付けられた名前は、もう出さない
  const ed = page.getByLabel('ノートの文章');
  await expect(ed.locator('p')).toHaveText(['一行目', '二行目', '図の説明']);
  await expect(ed.locator('.ink path')).toHaveCount(1);
  await ed.getByText('図の説明').click(); await page.keyboard.press('End'); await page.keyboard.type('。続き');
  await expect(page.getByText('保存しました')).toBeVisible();
  await page.getByRole('searchbox', { name: '検索' }).fill('説明。続き');
  await expect(page.locator('.item')).toHaveCount(1);
  await page.reload();
  await expect(page.getByLabel('ノートの文章')).toContainText('図の説明。続き');
});
