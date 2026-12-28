// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ApiError, api } from './api.ts';
import { PictureWindow } from './PictureWindow.tsx';
import type { NoteDoc } from './shared/noteDoc.ts';
import { mixedDoc, pictureNode } from './testing.ts';

const A = '00000001-0000-4000-8000-000000000000.png';
const close = vi.fn();
let saved: { rev: number; doc: NoteDoc }, clock = 0;
const show = async (nth = 1) => { await act(async () => { render(<PictureWindow videoId={5} file={A} nth={nth} close={close} />); }); clock += 1000; };
const draw = () => act(async () => {
  const canvas = document.querySelector('.canvas')!;
  fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1, button: 0 }); fireEvent.pointerUp(canvas, { pointerId: 1 });
});
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const inks = () => saved.doc.content.map(n => (n.attrs?.ink as unknown[] | undefined)?.length);

beforeEach(() => {
  close.mockClear(); clock = 0; saved = { rev: 3, doc: mixedDoc(pictureNode(A), '間', pictureNode(A), '') };
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
  vi.spyOn(api, 'image').mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, 'note').mockImplementation(async videoId => ({ videoId, updatedAt: '', ...saved }));
  vi.spyOn(api, 'saveNote').mockImplementation(async (videoId, rev, doc) => {
    if (rev !== saved.rev) throw new ApiError('conflict', '');
    saved = { rev: rev + 1, doc };
    return { videoId, updatedAt: '', ...saved };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test('押した1枚を開き、線を引くたびにノートへ保存する。完了で窓を閉じる', async () => {
  await show(); await draw(); expect(inks()).toEqual([0, undefined, 1, undefined]);
  await draw(); expect(inks()).toEqual([0, undefined, 2, undefined]);
  await click('完了'); expect(close).toHaveBeenCalledTimes(1);
});
test('その間に別の画面でノートが変わっても、その内容に書き込みだけを入れる', async () => {
  await show(); await draw();
  saved = { rev: 9, doc: mixedDoc('書き足した文', ...saved.doc.content) };
  let raced = false; // 読んだ直後に、もう一度変わる
  vi.mocked(api.note).mockImplementation(async id => { const n = { videoId: id, updatedAt: '', ...saved }; if (!raced) { raced = true; saved = { ...saved, rev: 10 }; } return n; });
  await draw();
  expect(inks()).toEqual([undefined, 0, undefined, 2, undefined]); expect(saved.rev).toBe(11);
});
test('保存できなければ知らせ、完了でもう一度保存する。だめなら閉じない', async () => {
  await show(); vi.mocked(api.saveNote).mockRejectedValue(new ApiError('full', '空き容量を確かめてください')); await draw();
  expect(screen.getByRole('alert')).toHaveTextContent('空き容量を確かめてください');
  await click('完了'); expect(close).not.toHaveBeenCalled(); expect(document.querySelectorAll('.canvas path')).toHaveLength(1);
  vi.mocked(api.saveNote).mockImplementation(async (videoId, rev, doc) => { saved = { rev: rev + 1, doc }; return { videoId, updatedAt: '', ...saved }; });
  await click('完了'); expect(close).toHaveBeenCalledTimes(1); expect(inks()).toEqual([0, undefined, 1, undefined]);
});
test('画像の削除は、確かめてから消して閉じる', async () => {
  await show(); await click('画像を削除'); expect(api.saveNote).not.toHaveBeenCalled();
  await click('削除する'); expect(saved.doc.content.map(n => n.type)).toEqual(['picture', 'paragraph', 'paragraph']); expect(close).toHaveBeenCalled();
});
test('もうない画像なら知らせる', async () => {
  await show(2); expect(screen.getByRole('alert')).toHaveTextContent('この画像は、ノートから外されています');
  await click('閉じる'); expect(close).toHaveBeenCalled();
});
