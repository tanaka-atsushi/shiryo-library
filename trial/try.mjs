// 試作の編集欄を、Chromeで動かして確かめる
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
const root = import.meta.dirname + '/../', S = process.argv[2] + '/'; // 画面の写しの置き場所
const b = await chromium.launch({ channel: 'chrome' });
let bad = 0;
const ok = (name, v, extra = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'NG  ', name, v ? '' : extra); };
async function open() {
  const page = await b.newPage({ viewport: { width: 1000, height: 1500 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => { bad++; console.log('PAGEERROR', e.message); });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log('CONSOLE', m.text().slice(0, 300)); });
  page.on('request', r => { if (/^https?:/.test(r.url())) { bad++; console.log('NET', r.url()); } });
  await page.goto(pathToFileURL(root + 'trial/note-editor.html').href);
  const ed = page.getByRole('textbox', { name: '学びノート' });
  await ed.waitFor();
  return { page, ed, html: () => ed.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('figure').forEach(f => f.replaceWith('[IMG]')); return c.innerHTML; }) };
}
const paste = (ed, d) => ed.evaluate(async (e, d) => {
  const t = new DataTransfer();
  if (d.html) t.setData('text/html', d.html);
  if (d.text) t.setData('text/plain', d.text);
  for (let i = 0; i < (d.images ?? 0); i++) {
    const c = new OffscreenCanvas(200, 100 + i * 50); c.getContext('2d').fillRect(0, 0, 50, 50);
    t.items.add(new File([await c.convertToBlob()], `${i}.png`, { type: 'image/png' }));
  }
  e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
}, d);
const wipe = async (page, ed) => { await ed.focus(); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); };

async function writing() {
  const { page, ed, html } = await open();
  await page.locator('.pic img').evaluate(i => i.decode());
  await page.screenshot({ path: S + 'wide.png' });
  await page.getByRole('button', { name: '横のパネルの幅' }).click();
  await page.screenshot({ path: S + 'narrow.png' });
  await page.locator('.pic').click(); await page.waitForTimeout(100); await page.screenshot({ path: S + 'viewer.png' }); await page.keyboard.press('Escape');
  ok('横にはみ出さない', await page.locator('.editor').evaluate(e => e.scrollWidth <= e.clientWidth));
  await page.getByRole('button', { name: '整理ページの幅' }).click();
  await wipe(page, ed);
  ok('全部消すと案内文', /is-editor-empty/.test(await html()) && !/IMG/.test(await html()), await html());
  await page.keyboard.type('abc ');
  await page.keyboard.press('Control+b'); await page.keyboard.type('bold'); await page.keyboard.press('Control+b'); await page.keyboard.type(' x');
  ok('Ctrl+B', /abc <strong>bold<\/strong> x/.test(await html()), await html());
  await page.keyboard.press('Enter'); await page.keyboard.type('- one'); await page.keyboard.press('Enter'); await page.keyboard.type('two');
  ok('「- 」で箇条書き', /<ul.*one.*two/.test(await html()), await html());
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '文字の大きさ' }).click(); await page.getByRole('button', { name: '見出し' }).click(); await page.keyboard.type('head');
  ok('見出し', /<h3>head<\/h3>/.test(await html()), await html());
  await page.keyboard.press('Enter');
  // 日本語の変換
  const cdp = await page.context().newCDPSession(page);
  await page.getByRole('button', { name: '太字' }).click();
  for (const t of ['わ', 'わき', 'わきを', '脇を']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await cdp.send('Input.insertText', { text: '脇を' });
  for (const t of ['し', 'しめ', '締め']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await cdp.send('Input.insertText', { text: '締める' });
  ok('太字のまま日本語の変換', /<strong>脇を締める<\/strong>/.test(await html()), await html());
  await page.keyboard.press('Control+z');
  ok('Ctrl+Z', !/脇を締める/.test(await html()), await html());
  await page.keyboard.press('Control+y');
  ok('Ctrl+Y', /脇を締める/.test(await html()), await html());
  await page.close();
}
async function links() {
  const { page, ed, html } = await open();
  await wipe(page, ed);
  await page.keyboard.type('see https://example.com/a next');
  ok('URLを打つとリンク', /<a[^>]*href="https:\/\/example.com\/a"[^>]*>https:\/\/example.com\/a<\/a> next/.test(await html()), await html());
  await wipe(page, ed);
  await page.keyboard.type('node.js is'); ok('node.js はリンクにしない', !/<a/.test(await html()), await html());
  await wipe(page, ed);
  await page.keyboard.type('foo word'); await page.keyboard.press('Control+Shift+ArrowLeft'); await page.keyboard.press('Control+k');
  const url = page.getByRole('textbox', { name: 'リンク先' });
  ok('Ctrl+Kで欄に移る', await url.evaluate(e => e === document.activeElement));
  ok('選んだ文字が見える', await ed.locator('.selection').innerText() === 'word');
  await page.screenshot({ path: S + 'link.png' });
  await page.keyboard.type('javascript:alert(1)'); await page.keyboard.press('Enter');
  ok('危ないリンクは断る', await page.getByRole('alert').isVisible() && !/<a/.test(await html()));
  await url.fill('example.com/x'); await page.keyboard.press('Enter'); await page.keyboard.type(' tail');
  ok('選んだ文字にリンク、続きは普通の文字', /foo <a[^>]*href="https:\/\/example.com\/x"[^>]*>word<\/a> tail/.test(await html()), await html());
  await ed.locator('a').click();
  { const a = await ed.locator('a').boundingBox(), b = await page.locator('.link-popup').boundingBox(); ok('リンクのすぐ下に出る', Math.abs(a.x - b.x) < 3 && b.y >= a.y + a.height - 4 && b.y - a.y - a.height < 14, JSON.stringify([a, b])); }
  await page.screenshot({ path: S + 'link2.png' });
  ok('リンク先が出る', await page.locator('.link-info .go').innerText() === 'https://example.com/x');
  await page.getByRole('button', { name: '変更' }).click(); ok('変更の欄に、今の文字とリンクが入る', await page.getByRole('textbox', { name: '表示する文字' }).inputValue() === 'word' && await url.inputValue() === 'https://example.com/x'); await url.fill('https://example.org'); await page.keyboard.press('Enter');
  ok('リンク先の変更', /href="https:\/\/example.org\/"[^>]*>word</.test(await html()), await html());
  await ed.locator('a').click(); await page.getByRole('button', { name: '削除' }).click();
  ok('外した後に文字が選ばれたままにならない', await page.evaluate(() => getSelection().isCollapsed));
  ok('リンクを外す', !/<a/.test(await html()) && /foo word tail/.test(await html()), await html());
  await page.keyboard.press('Control+End'); await page.waitForTimeout(100); ok('リンクから離れると消える', await page.locator('.link-popup').count() === 0); await page.getByRole('button', { name: 'リンク', exact: true }).click();
  await page.getByRole('textbox', { name: '表示する文字' }).fill('解説'); await url.fill('https://example.com'); await page.keyboard.press('Enter'); await page.keyboard.type('。');
  ok('文字ごとリンクを足す', /<a[^>]*>解説<\/a>。/.test(await html()), await html());
  await ed.locator('a').click(); await page.getByRole('button', { name: '変更' }).click(); await page.getByRole('textbox', { name: '表示する文字' }).fill('説明書'); await page.keyboard.press('Enter');
  ok('表示する文字の変更', /<a[^>]*>説明書<\/a>。/.test(await html()), await html());
  await page.getByRole('button', { name: '横のパネルの幅' }).click(); await ed.locator('a').click(); await page.waitForTimeout(50);
  ok('狭い幅でもリンクの窓がはみ出さない', await page.locator('.editor').evaluate(e => e.scrollWidth <= e.clientWidth)); await page.screenshot({ path: S + 'link3.png' });
  await page.getByRole('button', { name: '整理ページの幅' }).click();
  await wipe(page, ed);
  await paste(ed, { html: '<h2 style="color:red">題</h2><p><span style="color:red;font-size:40px">赤い</span><b>太い</b><a href="https://example.com/">先</a><a href="javascript:alert(1)">悪</a></p><img src="https://example.com/x.png"><table><tr><td>表</td></tr></table>', text: 'x' });
  const h = await html();
  ok('貼り付けは色や大きさを捨てる', !/style=|color|<img|javascript/.test(h) && /<strong>太い<\/strong>/.test(h) && /href="https:\/\/example.com\/"/.test(h) && /悪/.test(h) && /表/.test(h), h);
  await page.close();
}
async function pictures() {
  const { page, ed, html } = await open();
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
  const pic = i => ed.locator('.pic').nth(i), view = page.getByRole('dialog'), canvas = view.locator('.canvas'), lines = i => pic(i).locator('svg.ink path').count();
  await page.setViewportSize({ width: 1200, height: 800 });
  const small = await pic(0).boundingBox();
  await pic(0).dblclick(); await view.waitFor();
  ok('ダブルクリックで開いても点が付かない', await canvas.locator('path').count() === 0);
  await page.waitForTimeout(450);
  const box = await canvas.boundingBox(), area = await view.locator('.area').boundingBox();
  ok('大きく出て、画面に収まる', box.width > small.width * 1.4 && box.width <= area.width + 1 && box.height <= area.height + 1, JSON.stringify([small, box, area]));
  const drag = async (x1, y1, x2, y2) => { await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 6 }); await page.mouse.up(); };
  await drag(box.x + 50, box.y + 50, box.x + 250, box.y + 90);
  ok('開いてすぐマーカーを引ける', await canvas.locator('path.marker').count() === 1);
  // 指した所を中心に拡大する
  const spot = { x: box.x + box.width * .25, y: box.y + box.height * .25 };
  await page.mouse.move(spot.x, spot.y); await page.keyboard.down('Control'); await page.mouse.wheel(0, -500); await page.keyboard.up('Control'); await page.waitForTimeout(150);
  const big = await canvas.boundingBox();
  ok('Ctrl+ホイールで拡大', big.width > box.width * 2);
  ok('指した所が動かない', Math.abs((spot.x - big.x) / big.width - .25) < .01 && Math.abs((spot.y - big.y) / big.height - .25) < .01, JSON.stringify([spot, big]));
  await view.getByRole('button', { name: 'ペン' }).click(); await drag(spot.x, spot.y, spot.x + 100, spot.y);
  const d = await canvas.locator('path.pen').getAttribute('d'), [px, py] = d.slice(1).split('L')[0].split(' ').map(Number);
  ok('拡大中も、指した所に線が付く', Math.abs(px - 250) < 4 && Math.abs(py / (1000 * box.height / box.width) - .25) < .01, d);
  await page.screenshot({ path: S + 'zoom.png' });
  await view.getByRole('button', { name: '動かす' }).click(); await drag(spot.x + 200, spot.y + 200, spot.x + 100, spot.y + 150);
  const moved = await canvas.boundingBox(); ok('つかんで動かせる', Math.abs(big.x - moved.x - 100) < 3 && Math.abs(big.y - moved.y - 50) < 3 && await canvas.locator('path').count() === 2, JSON.stringify([big, moved]));
  await view.getByRole('button', { name: /倍/ }).click(); await page.waitForTimeout(100);
  ok('全体に戻る', Math.abs((await canvas.boundingBox()).width - box.width) < 1);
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
  await page.setViewportSize({ width: 1000, height: 1500 });
  // 移動
  const files = () => ed.locator('figure .pic').evaluateAll(e => e.map(x => Math.round(x.clientHeight)));
  const before = await files();
  await ed.locator('.pic').first().dragTo(ed.getByText('NEXT'), { targetPosition: { x: 5, y: 25 } });
  ok('画像をドラッグで動かす（増えない）', await n() === 2 && JSON.stringify(await files()) === JSON.stringify(before.reverse()), JSON.stringify([before, await files(), await html()]));
  await page.screenshot({ path: S + 'pictures.png', fullPage: true });
  // コピーして貼る
  await pic(0).click(); await view.waitFor(); await page.keyboard.press('Escape'); await view.waitFor({ state: 'hidden' }); await page.waitForTimeout(150); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+End'); await page.keyboard.press('Control+v');
  await page.waitForTimeout(300); ok('画像のコピーと貼り付け', await n() === 3, String(await n()));
  // ファイルを落とす
  await ed.evaluate(async e => {
    const c = new OffscreenCanvas(100, 100); c.getContext('2d').fillRect(0, 0, 9, 9);
    const t = new DataTransfer(); t.items.add(new File([await c.convertToBlob()], 'a.png', { type: 'image/png' }));
    e.querySelector('p').scrollIntoView(); const r = e.querySelector('p').getBoundingClientRect();
    e.querySelector('p').dispatchEvent(new DragEvent('drop', { dataTransfer: t, clientX: r.x + 5, clientY: r.y + 5, bubbles: true, cancelable: true }));
  }); await page.waitForTimeout(300); ok('画像ファイルを落とす', await n() === 4, String(await n()));
  await page.locator('input[type=file]').setInputFiles({ name: 'a.gif', mimeType: 'image/gif', buffer: Buffer.from('x') });
  ok('使えない画像は知らせる', await page.getByRole('alert').isVisible());
  await page.close();
}
async function tabs() {
  const { page, ed, html } = await open();
  const k = async (...keys) => { for (const x of keys) await page.keyboard.press(x); };
  const type = t => page.keyboard.type(t);
  /** 行ごとの、左端からの下がり具合（px） */
  const lefts = () => ed.evaluate(e => { const x0 = e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft); return [...e.querySelectorAll('p,h3')].filter(p => p.textContent).map(p => `${p.textContent.replaceAll('\t', '→')}:${Math.round(p.getBoundingClientRect().left - x0)}`).join(' '); });
  const is = async (name, want) => { const got = await lefts(); ok(name, got === want, `${got} / ${await html()}`); };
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
  await page.screenshot({ path: S + 'tabs.png' });
  await wipe(page, ed); await type('x'); await k('Home', 'Tab'); await type('- '); await is('字下げした文をリストに変える', 'x:54');
  await k('Shift+Tab'); await is('変えた後も戻せる', 'x:24');
  await wipe(page, ed); await type('x'); await k('Home');
  await page.getByRole('button', { name: '字下げ', exact: true }).click(); await is('字下げのボタン', 'x:30');
  await page.getByRole('button', { name: '文字の大きさ' }).click(); await page.getByRole('button', { name: '見出し' }).click(); await is('見出しにしても字下げが残る', 'x:30');
  await page.getByRole('button', { name: '字下げを戻す' }).click(); await is('戻すボタン', 'x:0');
  await k('Escape', 'Tab'); ok('EscのあとのTabは次へ移る', await ed.evaluate(e => e !== document.activeElement));
  await page.close();
}
async function looks() {
  const { page, ed, html } = await open();
  const b = (name, exact = true) => page.getByRole('button', { name, exact });
  const css = (text, prop) => ed.evaluate((e, [text, prop]) => { const w = document.createTreeWalker(e, 4); while (w.nextNode()) if (w.currentNode.data.includes(text)) return getComputedStyle(w.currentNode.parentElement)[prop]; }, [text, prop]);
  const start = async () => { await wipe(page, ed); await page.keyboard.type('one two'); await page.keyboard.press('Control+Shift+ArrowLeft'); await page.waitForTimeout(60); };
  const group = name => page.getByRole('group', { name, exact: true });
  await start();
  await b('文字の色').click(); await page.screenshot({ path: S + 'colors.png' }); await group('文字の色').last().getByRole('button', { name: '中くらいの赤' }).click();
  ok('文字の色', await css('two', 'color') === 'rgb(204, 0, 0)' && await css('one', 'color') !== 'rgb(204, 0, 0)', await html());
  await b('文字の色').click(); await group('背景の色').getByRole('button', { name: 'うすい黄' }).click();
  ok('背景の色を足しても、文字の色が残る', await css('two', 'backgroundColor') === 'rgb(255, 242, 204)' && await css('two', 'color') === 'rgb(204, 0, 0)', await html());
  await b('文字の大きさ').click(); await page.screenshot({ path: S + 'sizes.png' }); await b('特大').click();
  ok('文字の大きさ', parseFloat(await css('two', 'fontSize')) > 25, await html());
  await b('書体').click(); await page.screenshot({ path: S + 'fonts.png' }); await b('明朝').click();
  ok('書体', /Mincho/.test(await css('two', 'fontFamily')), await html());
  ok('ボタンに今の書体が出る', await b('書体').innerText() === '明朝');
  await b('取り消し線').click(); ok('取り消し線', /<s>/.test(await html()), await html());
  await page.screenshot({ path: S + 'looks.png' });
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
  await b('文字の大きさ').click(); await page.keyboard.press('Escape'); ok('Escで一覧を閉じる', await b('特大').count() === 0);
  await b('文字をそろえる').click(); await b('中央にそろえる').click(); ok('中央にそろえる', await css('next', 'textAlign') === 'center' && await css('blue', 'textAlign') !== 'center', await html());
  await page.keyboard.press('Control+Shift+e'); await page.keyboard.press('Control+Shift+l'); ok('左に戻す', !/data-align/.test(await html()), await html());
  await b('引用').click(); ok('引用', /<blockquote><p[^>]*>.*next/.test(await html()), await html());
  await page.keyboard.press('Home'); await page.keyboard.press('Tab'); ok('引用の中でも字下げ', /<blockquote><p[^>]*data-indent="1"/.test(await html()), await html());
  await b('引用').click(); ok('引用をやめる', !/blockquote/.test(await html()), await html());
  // 狭い幅
  await b('横のパネルの幅').click(); ok('狭い幅では絞る', !await b('引用').isVisible() && await b('太字').isVisible()); await page.screenshot({ path: S + 'narrow2.png' });
  await b('ほかの書式').click(); ok('押すと全部出る', await b('引用').isVisible() && await b('書体').isVisible());
  await b('文字の色').click();
  const e = await page.locator('.editor').boundingBox(), m = await page.locator('.panel-menu').boundingBox();
  ok('狭い幅でも色の一覧がはみ出さない', m.x >= e.x && m.x + m.width <= e.x + e.width, JSON.stringify([e, m])); await page.screenshot({ path: S + 'narrow3.png' });
  await page.close();
}
const r = await Promise.allSettled([writing(), links(), pictures(), tabs(), looks()]);
for (const x of r) if (x.status === 'rejected') { bad++; console.log('FAILED', x.reason.message.slice(0, 600)); }
await b.close(); console.log(bad ? `${bad} problem(s)` : 'all ok');
