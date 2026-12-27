// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Video } from '../../../shared/types.ts';
import { sampleVideo } from '../sample.ts';
import { Title } from './Title.tsx';

const onRename = vi.fn();
const show = (over: Partial<Video> = {}) => render(<Title video={{ ...sampleVideo, ...over }} onRename={onRename} />);
const field = () => screen.getByLabelText('自分用の名前');
const edit = (button: string, text: string) => {
  fireEvent.click(screen.getByRole('button', { name: button }));
  fireEvent.change(field(), { target: { value: text } });
};
afterEach(() => { cleanup(); onRename.mockClear(); });

test('題名の場所で、前後の空白を除いて付けられる', () => {
  show(); edit('自分用の名前を付ける', ' ゼミ用 ');
  fireEvent.submit(field());
  expect(onRename.mock.calls).toEqual([['ゼミ用']]);
});
test('今の名前から直し、空にすると元の題名へ戻す', () => {
  show({ customName: 'ゼミ用' });
  fireEvent.click(screen.getByRole('button', { name: '自分用の名前を直す' }));
  expect(field()).toHaveValue('ゼミ用');
  fireEvent.change(field(), { target: { value: '' } });
  fireEvent.blur(field());
  expect(onRename.mock.calls).toEqual([[null]]);
});
test('Escでやめ、変換中のEscでは閉じない', () => {
  show(); edit('自分用の名前を付ける', 'x');
  fireEvent.keyDown(field(), { key: 'Escape', isComposing: true });
  expect(field()).toHaveValue('x');
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(screen.queryByLabelText('自分用の名前')).toBeNull();
  expect(onRename).not.toHaveBeenCalled();
});
test('変えずに閉じれば保存しない', () => {
  show(); fireEvent.click(screen.getByRole('button', { name: '自分用の名前を付ける' }));
  fireEvent.blur(field());
  expect(onRename).not.toHaveBeenCalled();
});
