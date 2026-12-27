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
  await page.getByRole('button', { name: '見出し' }).click(); await page.keyboard.type('head');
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
  ok('リンク先が出る', await page.locator('.href').innerText() === 'https://example.com/x');
  await page.getByRole('button', { name: '変更' }).click(); await url.fill('https://example.org'); await page.keyboard.press('Enter');
  ok('リンク先の変更', /href="https:\/\/example.org\/"[^>]*>word</.test(await html()), await html());
  await ed.locator('a').click(); await page.getByRole('button', { name: '外す' }).click();
  ok('外した後に文字が選ばれたままにならない', await page.evaluate(() => getSelection().isCollapsed));
  ok('リンクを外す', !/<a/.test(await html()) && /foo word tail/.test(await html()), await html());
  await page.keyboard.press('Control+End'); await page.waitForTimeout(100); await page.getByRole('button', { name: 'リンク', exact: true }).click();
  await page.getByRole('textbox', { name: '表示する文字' }).fill('解説'); await url.fill('https://example.com'); await page.keyboard.press('Enter'); await page.keyboard.type('。');
  ok('文字ごとリンクを足す', /<a[^>]*>解説<\/a>。/.test(await html()), await html());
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
  ok('時刻が付く', await ed.locator('.stamp').first().innerText() === '02:15');
  await paste(ed, { images: 1, text: '表の文字' });
  ok('文字と画像の両方なら文字', await n() === 2 && /NEXT表の文字/.test(await html()), await html());
  const cap = ed.getByRole('textbox', { name: '画像の説明' }).first();
  await cap.click(); await page.keyboard.type('hello'); await page.keyboard.press('Home'); await page.keyboard.type('12 ');
  ok('説明を書ける', await cap.inputValue() === '12 hello', await cap.inputValue());
  const cdp = await page.context().newCDPSession(page);
  for (const t of ['せ', 'せつ', '説']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
  await cdp.send('Input.insertText', { text: '説明' });
  ok('説明の日本語の変換', await cap.inputValue() === '12 説明hello', await cap.inputValue());
  await cap.press('Backspace');
  ok('説明での削除キーは画像を消さない', await n() === 2 && await cap.inputValue() === '12 説hello', await cap.inputValue());
  await ed.locator('.pic').first().click(); await page.keyboard.type('Z');
  ok('画像を選んで文字を打っても画像は残る', await n() === 2 && /Z/.test(await html()), await html());
  await ed.locator('.pic').first().click(); await page.keyboard.press('Delete');
  ok('画像をDeleteで消す', await n() === 1); await page.keyboard.press('Control+z');
  ok('戻すと説明も戻る', await n() === 2 && await cap.inputValue() === '12 説hello', await cap.inputValue());
  // 書き込み
  await ed.getByRole('button', { name: '書き込む' }).first().click();
  const box = await page.locator('.canvas').boundingBox();
  await page.mouse.move(box.x + 50, box.y + 50); await page.mouse.down(); await page.mouse.move(box.x + 150, box.y + 90, { steps: 5 }); await page.mouse.up();
  await page.getByRole('button', { name: '完了' }).click();
  ok('書き込みが残る', await ed.locator('figure').first().locator('svg.ink path').count() === 1);
  ok('書き込み後も画像は2枚', await n() === 2);
  // 移動
  const files = () => ed.locator('figure .pic').evaluateAll(e => e.map(x => Math.round(x.clientHeight)));
  const before = await files();
  await ed.locator('.pic').first().dragTo(ed.getByText('NEXT'), { targetPosition: { x: 5, y: 25 } });
  ok('画像をドラッグで動かす（増えない）', await n() === 2 && JSON.stringify(await files()) === JSON.stringify(before.reverse()), JSON.stringify([before, await files(), await html()]));
  await page.screenshot({ path: S + 'pictures.png', fullPage: true });
  // コピーして貼る
  await ed.locator('.pic').first().click(); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+End'); await page.keyboard.press('Control+v');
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
  await page.getByRole('button', { name: '見出し' }).click(); await is('見出しにしても字下げが残る', 'x:30');
  await page.getByRole('button', { name: '字下げを戻す' }).click(); await is('戻すボタン', 'x:0');
  await k('Escape', 'Tab'); ok('EscのあとのTabは次へ移る', await ed.evaluate(e => e !== document.activeElement));
  await page.close();
}
const r = await Promise.allSettled([writing(), links(), pictures(), tabs()]);
for (const x of r) if (x.status === 'rejected') { bad++; console.log('FAILED', x.reason.message.slice(0, 600)); }
await b.close(); console.log(bad ? `${bad} problem(s)` : 'all ok');
