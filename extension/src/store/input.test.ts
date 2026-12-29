import * as read from './input.ts';

const FILE = '00000000-0000-4000-8000-000000000000.png';
const text = (t: string, ...marks: unknown[]) => ({ type: 'text', text: t, ...(marks.length ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: 'paragraph', ...(content.length ? { content } : {}) });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const pen = { tool: 'pen', color: '#e0263c', width: 6, points: [[0, 0], [1000, 500]] };
const pic = (over = {}) => ({ type: 'picture', attrs: { file: FILE, ratio: 0.5, ink: [pen], ...over } });
const li = (...content: unknown[]) => ({ type: 'listItem', content });

test('編集欄で作れるものは、そのまま通る', () => {
  const all = doc(
    { type: 'heading', attrs: { level: 3, align: 'center', indent: 2 }, content: [text('題')] },
    p(text('a', { type: 'bold' }, { type: 'italic' }, { type: 'underline' }, { type: 'strike' }, { type: 'look', attrs: { font: 'mincho', size: 'huge', color: '#cc0000', back: '#fff2cc' } }), text('b', { type: 'look', attrs: { size: '1.3' } }),
      { type: 'hardBreak' }, text('先', { type: 'link', attrs: { href: 'https://example.com/' } })),
    { type: 'bulletList', attrs: { indent: 1 }, content: [li(p(), { type: 'orderedList', attrs: { start: 3 }, content: [li(p(text('甲')))] })] },
    { type: 'blockquote', content: [pic(), p()] });
  expect(read.doc(all)).toEqual(all);
});
test('既定のままの値と、決めていない値は書かない', () => expect(read.doc(doc(
  { type: 'paragraph', attrs: { indent: 0, align: null }, content: [text('a', { type: 'link', attrs: { href: 'https://a.jp', target: '_blank', rel: 'x', class: null, title: null } },
    { type: 'look', attrs: { font: null, size: 'large', color: null, back: null } })], extra: 1 },
  { type: 'orderedList', attrs: { indent: 0, start: 1, type: null }, content: [li(p())] }))).toEqual(doc(
  p(text('a', { type: 'link', attrs: { href: 'https://a.jp' } }, { type: 'look', attrs: { size: 'large' } })), { type: 'orderedList', content: [li(p())] })));

const deep = (n: number): unknown => n ? { type: 'blockquote', content: [deep(n - 1)] } : p();
test.each<[string, unknown]>([
  ['文字', 'x'], ['null', null], ['中身がない', doc()], ['doc以外', p()], ['知らない部品', doc({ type: 'iframe' })], ['nullの部品', doc(null)],
  ['文章の外の文字', doc(text('a'))], ['段落の中の段落', doc(p(p()))], ['リストの外の項目', doc(li(p()))], ['空のリスト', doc({ type: 'bulletList', content: [] })],
  ['リストの中の段落', doc({ type: 'bulletList', content: [p()] })], ['画像から始まる項目', doc({ type: 'bulletList', content: [li(pic())] })],
  ['空の文字', doc(p(text('')))], ['文字でない文字', doc(p({ type: 'text', text: 1 }))], ['長すぎる', doc(p(text('あ'.repeat(2_000_001))))], ['深すぎる', doc(deep(300))],
  ['別の見出し', doc({ type: 'heading', attrs: { level: 1 } })], ['大きすぎる字下げ', doc({ type: 'paragraph', attrs: { indent: 9 } })], ['知らない位置', doc({ type: 'paragraph', attrs: { align: 'x' } })],
  ['知らない書式', doc(p(text('a', { type: 'script' })))], ['知らない色', doc(p(text('a', { type: 'look', attrs: { color: 'red;x:url(//a)' } })))],
  ['大きすぎる文字', doc(p(text('a', { type: 'look', attrs: { size: '9.9' } })))], ['受け継いだ名前の書体', doc(p(text('a', { type: 'look', attrs: { font: 'toString' } })))],
  ['危ないリンク', doc(p(text('a', { type: 'link', attrs: { href: 'javascript:alert(1)' } })))], ['行き先のないリンク', doc(p(text('a', { type: 'link' })))],
  ['フォルダの外の画像', doc(pic({ file: '../../.env' }))], ['比のない画像', doc(pic({ ratio: 0 }))], ['中身のない画像', doc({ type: 'picture' })],
  ...['x', [null], [{ ...pen, tool: 'spray' }], [{ ...pen, color: '"/><script>' }], [{ ...pen, width: 7 }], [{ ...pen, points: [] }],
    [{ ...pen, points: [[0]] }], [{ ...pen, points: [[1001, 0]] }], [{ ...pen, points: [[0, 502]] }]].map((ink): [string, unknown] => [`書き込み ${JSON.stringify(ink)}`, doc(pic({ ink }))]),
])('%sは断る', (_, v) => expect(() => read.doc(v)).toThrow('正しくありません'));
