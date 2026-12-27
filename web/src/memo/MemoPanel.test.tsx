// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Memo } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { announceToAll } from '../store/changes.ts';
import { MemoPanel } from './MemoPanel.tsx';
import { parseTime } from './parseTime.ts';

const memo = (id: number, timeSec: number | null, body: string): Memo => ({ id, videoId: 1, timeSec, body, createdAt: '', updatedAt: '' });
const user = userEvent.setup();
const player = { time: 0 as number | null };
const goTo = vi.fn(), onChanged = vi.fn();
let post: any, patch: any, del: any, list: any;
const show = async () => {
  await act(async () => { render(<MemoPanel videoId={1} getTime={() => player.time} goTo={goTo} onChanged={onChanged} />); });
};
const input = () => screen.getByLabelText('メモ');
const timeBox = () => screen.getByLabelText('メモの時刻');
const addMemo = async (text: string) => { await user.type(input(), text); await user.click(screen.getByRole('button', { name: 'メモを追加' })); };

beforeEach(() => {
  player.time = 0; goTo.mockClear(); onChanged.mockClear();
  list = vi.spyOn(api, 'memos').mockResolvedValue([memo(1, null, '全体'), memo(2, 10, '定義'), memo(3, 90, '実例')]);
  post = vi.spyOn(api, 'addMemo').mockImplementation(async (_v, m) => memo(9, m.timeSec, m.body));
  patch = vi.spyOn(api, 'patchMemo').mockImplementation(async (id, m) => memo(id, m.timeSec ?? null, m.body ?? ''));
  del = vi.spyOn(api, 'deleteMemo').mockResolvedValue(undefined);
});
afterEach(async () => { if (screen.queryByLabelText('メモ')) await user.clear(input()); vi.restoreAllMocks(); });

test.each([['3:12', 192], ['1:02:03', 3723], ['', null], ['3:72', null], ['1:72:00', null], ['90:00', 5400], ['45', 45], ['３：１２', 192], ['abc', null]])(
  '時刻入力 %s', (a, b) => expect(parseTime(a)).toBe(b));

test('追加した時点の再生時刻が入り、時刻順の場所に並ぶ', async () => {
  await show();
  player.time = 50.7;
  await addMemo('途中');
  expect(post).toHaveBeenCalledWith(1, { timeSec: 50, body: '途中' });
  expect(within(screen.getByRole('list')).getAllByRole('listitem').map(li => li.textContent)).toEqual(
    ['全体', '定義', '途中', '実例'].map(t => expect.stringContaining(t)));
  expect(input()).toHaveValue('');
  expect(onChanged).toHaveBeenCalled();
});
test('Enterで追加し、変換確定のEnterとShift+Enterでは追加しない', async () => {
  await show();
  await user.type(input(), '定義');
  fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input(), { key: 'Enter', keyCode: 229 });
  fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
  expect(post).not.toHaveBeenCalled();
  await user.type(input(), '{Enter}');
  expect(post).toHaveBeenCalledTimes(1);
});
test('手で直した時刻に固定し、追加後は再生に合わせる', async () => {
  await show();
  player.time = 5;
  await waitFor(() => expect(timeBox()).toHaveValue('00:05'));
  fireEvent.change(timeBox(), { target: { value: '3:12' } });
  player.time = 6;
  await addMemo('x');
  expect(post).toHaveBeenCalledWith(1, { timeSec: 192, body: 'x' });
  await waitFor(() => expect(timeBox()).toHaveValue('00:06'));
});
test('時刻を付けないことも選べる', async () => {
  await show();
  await user.click(screen.getByLabelText('時刻を付けない'));
  await addMemo('x');
  expect(post).toHaveBeenCalledWith(1, { timeSec: null, body: 'x' });
});
test('読めない時刻では送らず、直し方を示す', async () => {
  await show();
  fireEvent.change(timeBox(), { target: { value: '3:72' } });
  await addMemo('x');
  expect(post).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('3:12');
  expect(input()).toHaveValue('x');
});
test('再生できない動画でも、時刻を手で入れるか空のまま残せる', async () => {
  player.time = null;
  await show();
  expect(timeBox()).toHaveValue('');
  await addMemo('空');
  expect(post).toHaveBeenLastCalledWith(1, { timeSec: null, body: '空' });
  fireEvent.change(timeBox(), { target: { value: '1:00' } });
  await addMemo('あり');
  expect(post).toHaveBeenLastCalledWith(1, { timeSec: 60, body: 'あり' });
});
test('保存に失敗したら入力を残す', async () => {
  await show();
  post.mockRejectedValue(new Error('だめ'));
  await addMemo('消えない');
  expect(input()).toHaveValue('消えない');
  expect(screen.getByRole('alert')).toHaveTextContent('だめ');
});
test('書きかけは、別の動画を見て戻っても残る', async () => {
  await show();
  await user.type(input(), '途中まで');
  cleanup();
  await show();
  expect(input()).toHaveValue('途中まで');
});
test('時刻を押すとその場面へ移る', async () => {
  await show();
  await user.click(screen.getByRole('button', { name: '01:30' }));
  expect(goTo).toHaveBeenCalledWith(90);
});
test('本文と時刻を直せ、失敗しても入力が残る', async () => {
  await show();
  const row = () => screen.getAllByRole('listitem')[1];
  await user.click(within(row()).getByRole('button', { name: '直す' }));
  const body = within(row()).getByLabelText('メモの本文');
  patch.mockRejectedValueOnce(new Error('だめ'));
  await user.type(body, '2');
  fireEvent.change(within(row()).getByLabelText('時刻'), { target: { value: '0:20' } });
  await user.click(within(row()).getByRole('button', { name: '保存' }));
  expect(within(row()).getByLabelText('メモの本文')).toHaveValue('定義2');
  await user.click(within(row()).getByRole('button', { name: '保存' }));
  expect(patch).toHaveBeenLastCalledWith(2, { timeSec: 20, body: '定義2' });
  expect(row()).toHaveTextContent('00:20');
});
test('確認してから削除する', async () => {
  await show();
  await user.click(within(screen.getAllByRole('listitem')[2]).getByRole('button', { name: '削除' }));
  expect(del).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '削除する' }));
  expect(del).toHaveBeenCalledWith(3);
  await waitFor(() => expect(screen.queryByText('実例')).toBeNull());
});
test('読み込めなければ知らせ、もう一度読める', async () => {
  list.mockRejectedValueOnce(new Error('だめ'));
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('だめ');
  await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
  expect(await screen.findByText('定義')).toBeVisible();
});
test('別の画面で足したメモが出て、書きかけは残る', async () => {
  await show();
  await user.type(input(), '途中');
  list.mockResolvedValue([memo(1, null, '全体'), memo(4, 30, 'パネルから')]);
  announceToAll();
  expect(await screen.findByText('パネルから')).toBeVisible();
  expect(input()).toHaveValue('途中');
  list.mockRejectedValue(new Error('x'));
  announceToAll();
  await new Promise(ok => setTimeout(ok, 300));
  expect(screen.queryByRole('alert')).toBeNull();
});
test('書きかけのメモは、画面ごと閉じても残り、追加すると消える', async () => {
  await show(); await user.type(input(), '途中のメモ');
  expect(localStorage.getItem('memo-draft-1')).toBe('途中のメモ');
  cleanup(); await show(); expect(input()).toHaveValue('途中のメモ');
  await user.click(screen.getByRole('button', { name: 'メモを追加' }));
  expect(input()).toHaveValue(''); expect(localStorage.getItem('memo-draft-1')).toBeNull();
});
test('直している途中の時刻と本文は、画面が消えても残る。保存かキャンセルで消える', async () => {
  const edit = async () => user.click(screen.getAllByRole('button', { name: '直す' })[1]!);
  const again = async () => { cleanup(); await show(); };
  await show(); await edit();
  fireEvent.change(screen.getByLabelText('時刻'), { target: { value: '0:20' } });
  fireEvent.change(screen.getByLabelText('メモの本文'), { target: { value: '直した文' } });
  await again();
  expect(screen.getByLabelText('時刻')).toHaveValue('0:20'); expect(screen.getByLabelText('メモの本文')).toHaveValue('直した文');
  await user.click(screen.getByRole('button', { name: 'キャンセル' })); await again();
  expect(screen.queryByLabelText('メモの本文')).toBeNull();
  await edit(); fireEvent.change(screen.getByLabelText('メモの本文'), { target: { value: '直した文' } });
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith(2, { timeSec: 10, body: '直した文' })); await again();
  expect(screen.queryByLabelText('メモの本文')).toBeNull();
});
