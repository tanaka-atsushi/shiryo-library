// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import type { Stroke } from '../shared/types.ts';
import { Viewer } from './Viewer.tsx';

const onChange = vi.fn(), onClose = vi.fn(), onDelete = vi.fn();
let clock = 0;
let ui: ReturnType<typeof render>;
const show = (ink: Stroke[] = []) => { ui = render(<Viewer url="data:," ratio={0.5} first={ink} onChange={onChange} onDelete={onDelete} onClose={onClose} />); clock += 1000; };
const canvas = () => document.querySelector('.canvas')!;
const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, over = {}) => fireEvent[type](canvas(), { clientX: x, clientY: y, pointerId: 1, button: 0, ...over });
const drag = (over = {}) => { at('pointerDown', 10, 10, over); at('pointerMove', 60, 10, over); at('pointerUp', 60, 10, over); };
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const last = (): Stroke[] => onChange.mock.lastCall![0];
beforeEach(() => {
  onChange.mockClear(); onClose.mockClear();
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
});
afterEach(() => { ui.unmount(); vi.restoreAllMocks(); });

test('ペンとマーカーで、選んだ色と太さの線を引く', () => {
  show(); press('ペン'); press('青'); press('太'); drag();
  expect(last()).toEqual([{ tool: 'pen', color: '#1f6fe0', width: 12, points: [[100, 100], [600, 100]] }]);
  press('マーカー'); press('緑'); press('細'); drag();
  expect(last()[1]).toMatchObject({ tool: 'marker', color: '#17924f', width: 18 });
  press('ペン'); expect(screen.getByRole('button', { name: '青' })).toHaveAttribute('aria-pressed', 'true');
});
test('消しゴムで消し、キーで元に戻し、やり直す', () => {
  show([{ tool: 'pen', color: '#111111', width: 6, points: [[0, 100], [1000, 100]] }]);
  press('消しゴム'); at('pointerDown', 50, 10); at('pointerUp', 50, 10);
  expect(last()).toEqual([]);
  fireEvent.keyDown(canvas(), { key: 'z', ctrlKey: true }); expect(last()).toHaveLength(1);
  fireEvent.keyDown(canvas(), { key: 'y', ctrlKey: true }); expect(last()).toEqual([]);
});
test('右ボタンや2本目の指では描かない', () => {
  show(); press('ペン'); drag({ button: 2 }); expect(onChange).not.toHaveBeenCalled();
  at('pointerDown', 10, 10); at('pointerDown', 90, 40, { pointerId: 2 }); at('pointerMove', 90, 40, { pointerId: 2 }); at('pointerUp', 90, 40, { pointerId: 2 });
  expect(onChange).not.toHaveBeenCalled();
  at('pointerMove', 60, 10); at('pointerUp', 60, 10);
  expect(last()[0]!.points).toEqual([[100, 100], [600, 100]]);
});
test('描いている途中でEscを押しても、そこまでの線が残る', () => {
  show(); press('ペン'); at('pointerDown', 10, 10); at('pointerMove', 60, 10);
  fireEvent(document.querySelector('dialog')!, new Event('close'));
  expect(last()[0]!.points).toEqual([[100, 100], [600, 100]]);
  expect(onClose).toHaveBeenCalled();
});
test('開いた直後の1回は描かない。ダブルクリックで点が付かないようにする', () => { show(); clock -= 900; drag(); expect(onChange).not.toHaveBeenCalled(); });
test('保存できなかったことを知らせる', () => {
  ui = render(<Viewer url="data:," ratio={0.5} first={[]} problem="保存できませんでした" onChange={onChange} onDelete={onDelete} onClose={onClose} />);
  expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
});
test('画像を削除で知らせる', () => { show(); press('画像を削除'); expect(onDelete).toHaveBeenCalledTimes(1); });
test('完了で閉じる', () => { show(); press('完了'); expect(onClose).toHaveBeenCalled(); });
