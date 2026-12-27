// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Settings } from './Settings.tsx';

const SECRET = 'SECRET-abcdefghijklmnop_1234';
const user = userEvent.setup();
let kept: Record<string, unknown>;
beforeEach(() => {
  kept = {}; onKey.mockReset();
  vi.stubGlobal('chrome', { storage: { local: {
    get: async (n: string) => n in kept ? { [n]: kept[n] } : {}, set: async (v: object) => { Object.assign(kept, v); },
    remove: async (n: string) => { delete kept[n]; }, setAccessLevel: async () => {},
  } } });
});
afterEach(() => vi.unstubAllGlobals());
const onClose = vi.fn(), onKey = vi.fn();
const show = () => act(async () => { render(<Settings onClose={onClose} onKey={onKey} />); });
const box = () => screen.getByLabelText(/^APIキー/);

test('キーを保存すると入力欄は空になり、設定済みとだけ出る', async () => {
  await show();
  expect(screen.getByText('未設定')).toBeVisible();
  expect(box()).toHaveAttribute('type', 'password');
  await user.type(box(), ` ${SECRET} `);
  await user.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByText('設定済み')).toBeVisible();
  expect(Object.values(kept)).toEqual([SECRET]);
  expect(onKey).toHaveBeenCalledTimes(1); // 題名などをすぐ取り直す
  expect(box()).toHaveValue('');
  expect(document.body.innerHTML).not.toContain('SECRET');
});
test('設定済みで開いても、キーは出さない', async () => {
  kept.youtubeApiKey = SECRET; await show();
  expect(screen.getByText('設定済み')).toBeVisible();
  expect(box()).toHaveValue('');
  expect(document.body.innerHTML).not.toContain('SECRET');
});
test('形の違うものは断り、理由にも入力した内容を出さない', async () => {
  await show();
  await user.type(box(), 'SECRET x');
  await user.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('APIキーの形ではありません');
  expect(screen.getByRole('alert').textContent).not.toContain('SECRET');
  expect(kept).toEqual({});
});
test('閉じるボタンで閉じる', async () => {
  await show();
  await user.click(screen.getByRole('button', { name: '閉じる' }));
  expect(onClose).toHaveBeenCalled();
});
test('キーを消せる', async () => {
  kept.youtubeApiKey = SECRET; await show();
  await user.click(screen.getByRole('button', { name: 'キーを消す' }));
  expect(await screen.findByText('未設定')).toBeVisible();
  expect(kept).toEqual({});
});
