import { asText, filesIn, fromBlocks, isFilled, linesOf, pictureIn, withInk, type NoteDoc, type OldBlock } from './noteDoc.ts';

const t = (text: string): OldBlock => ({ id: text, kind: 'text', text });
const image = (file: string, over = {}): OldBlock => ({ id: file, kind: 'image', file, ratio: 0.5, timeSec: 75, caption: '', ink: [], ...over });
const p = (text?: string) => text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
const pic = (file: string, ink: unknown[] = []) => ({ type: 'picture', attrs: { file, ratio: 0.5, ink } });
const doc = (...content: unknown[]) => ({ type: 'doc', content }) as NoteDoc;
const pen = { tool: 'pen' as const, color: '#e0263c', width: 6, points: [[1, 2]] as [number, number][] };

describe('前の形のノートを変える', () => {
  test('行ごとに段落にし、画像の説明はすぐ下の文章にする。書き込みは残し、時刻は外す', () =>
    expect(fromBlocks([t('一行目\n\n三行目'), image('a.png', { caption: '図の説明', ink: [pen] }), t('続き')])).toEqual(
      doc(p('一行目'), p(), p('三行目'), pic('a.png', [pen]), p('図の説明'), p('続き'))));
  test('最後が画像なら、続きを書く場所を足す', () => expect(fromBlocks([image('a.png')])).toEqual(doc(pic('a.png'), p())));
  test('画像の間や先頭の、何も書いていない欄は、空の行として残さない', () =>
    expect(fromBlocks([t(''), image('a.png'), t(''), image('b.png'), t('')])).toEqual(doc(pic('a.png'), pic('b.png'), p())));
  test('空のノートは、空の1行', () => { expect(fromBlocks([t('')])).toEqual(doc(p())); expect(fromBlocks([])).toEqual(doc(p())); });
});

const li = (...content: unknown[]) => ({ type: 'listItem', content });
const rich = doc(
  { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '題' }] },
  { type: 'bulletList', content: [li(p('一'), { type: 'orderedList', attrs: { start: 3 }, content: [li(p('甲')), li(p('乙'))] }), li(p('二'))] },
  { type: 'blockquote', content: [pic('a.png'), { type: 'paragraph', content: [{ type: 'text', text: '太', marks: [{ type: 'bold' }] }, { type: 'text', text: '字' }, { type: 'hardBreak' }, { type: 'text', text: '次' }] }] },
  pic('b.png'), p(), pic('a.png'));

test('使っている画像を、入れ子の中からも集める', () => expect(filesIn(rich)).toEqual(new Set(['a.png', 'b.png'])));
test('文章を行ごとに取り出す。書式で分かれた文字はつなぐ', () => expect(linesOf(rich)).toEqual(['題', '一', '甲', '乙', '二', '太字', '次']));
test('文字か画像があれば、書いてあるとみなす', () => {
  expect([rich, doc(pic('a.png')), doc(p('x'))].map(isFilled)).toEqual([true, true, true]);
  expect([doc(p()), doc(p(' ')), doc({ type: 'bulletList', content: [li(p())] })].map(isFilled)).toEqual([false, false, false]);
});
test('コピー用の文字にする', () => expect(asText(rich)).toBe('題\n・一\n　3. 甲\n　4. 乙\n・二\n［画像］\n太字\n次\n［画像］\n\n［画像］'));

describe('1枚の画像の書き込みを変える', () => {
  test('同じ画像の何枚目かで選ぶ', () => {
    const doc2 = withInk(rich, 'a.png', 1, [pen])!;
    expect([0, 1, 2].map(n => pictureIn(doc2, 'a.png', n)?.ink)).toEqual([[], [pen], undefined]);
  });
  test('同じ画像が何枚あっても、指した1枚だけを変え、元の内容には触れない', () => {
    const next = withInk(rich, 'a.png', 1, [pen])!;
    expect(next.content.at(-1)).toEqual(pic('a.png', [pen]));
    expect(next.content.slice(0, -1)).toEqual(rich.content.slice(0, -1));
    expect(rich.content.at(-1)).toEqual(pic('a.png'));
    expect(withInk(rich, 'a.png', 0, [pen])!.content[2]!.content![0]).toEqual(pic('a.png', [pen]));
  });
  test('nullなら画像ごと消し、空になった入れ物には空の行を残す', () => {
    expect(withInk(rich, 'b.png', 0, null)!.content.map(n => n.type)).toEqual(['heading', 'bulletList', 'blockquote', 'paragraph', 'picture']);
    expect(withInk(doc({ type: 'blockquote', content: [pic('a.png')] }), 'a.png', 0, null)).toEqual(doc({ type: 'blockquote', content: [p()] }));
    expect(withInk(doc(pic('a.png')), 'a.png', 0, null)).toEqual(doc(p()));
  });
  test('もうない画像ならnull', () => { expect(withInk(rich, 'a.png', 2, [])).toBeNull(); expect(withInk(rich, 'z.png', 0, [])).toBeNull(); });
});
