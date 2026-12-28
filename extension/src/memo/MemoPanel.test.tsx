// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { Memo } from '../shared/types.ts';
import { api } from '../api.ts';
import { announceToAll } from '../store/changes.ts';
import { MemoPanel } from './MemoPanel.tsx';
import { parseTime } from './parseTime.ts';

const memo = (id: number, timeSec: number | null, body: string): Memo => ({ id, videoId: 1, timeSec, body, createdAt: '', updatedAt: '' });
const user = userEvent.setup();
const goTo = vi.fn(), onChanged = vi.fn();
let post: any, patch: any, del: any, list: any;
const Host = ({ open, ...over }: { open: boolean } & Partial<Parameters<typeof MemoPanel>[0]>) => {
  const [list, setList] = useState(open);
  return <><MemoPanel videoId={1} durationSec={600} goTo={goTo} onChanged={onChanged} list={list} onList={setList} {...over} />
    <p>外側</p></>;
};
/** 横のパネル。再生中の時刻が分かり、書く欄がいつも出る。返り値で再生を進める */
const show = async (playingSec: number | null = 0) => {
  const shown = await act(async () => render(<Host open playingSec={playingSec} />));
  return (sec: number) => shown.rerender(<Host open playingSec={sec} />);
};
/** 整理ページ。書く欄は、ボタンを押すと出る */
const showPage = async (over = {}) => { await act(async () => { render(<Host open={false} {...over} />); }); };
const input = () => screen.getByLabelText('メモ');
const timeBox = () => screen.getByLabelText('メモの時刻');
const addMemo = (text: string) => user.type(input(), `${text}{Enter}`);
const button = (name: RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  goTo.mockClear(); onChanged.mockClear();
  list = vi.spyOn(api, 'memos').mockResolvedValue([memo(1, null, '全体'), memo(2, 10, '定義'), memo(3, 90, '実例')]);
  post = vi.spyOn(api, 'addMemo').mockImplementation(async (_v, m) => memo(9, m.timeSec, m.body));
  patch = vi.spyOn(api, 'patchMemo').mockImplementation(async (id, m) => memo(id, m.timeSec ?? null, m.body ?? ''));
  del = vi.spyOn(api, 'deleteMemo').mockResolvedValue(undefined);
});
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

test.each([['3:12', 192], ['1:02:03', 3723], ['', null], ['3:72', null], ['1:72:00', null], ['90:00', 5400], ['45', 45], ['３：１２', 192], ['abc', null]])(
  '時刻入力 %s', (a, b) => expect(parseTime(a)).toBe(b));

test('追加した時点の再生時刻が入り、時刻順の場所に並ぶ', async () => {
  const play = await show(); play(50.7);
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
test('横のパネルには、書く欄だけを出す。時刻が分からなければ、時刻なしで残す', async () => {
  await show(null);
  expect(document.querySelectorAll('.compose input, .compose button')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: /^メモを追加/ })).toBeNull();
  await addMemo('x');
  expect(post).toHaveBeenCalledWith(1, { timeSec: null, body: 'x' });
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
  await user.type(input(), '{Enter}');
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
describe('タイムライン', () => {
  const mark = button, head = () => screen.queryByRole('img', { name: /^再生位置/ });
  const bubble = () => document.querySelector<HTMLElement>('.bubble');
  /** 幅600pxの線の、端からxの所を押す。長さは600秒なので、1pxが1秒 */
  const pressLine = (x: number) => {
    const line = document.querySelector<HTMLElement>('.line')!;
    vi.spyOn(line, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 600 } as DOMRect);
    fireEvent.click(line, { clientX: x });
  };
  const wait = (ms: number) => act(() => new Promise(ok => setTimeout(ok, ms)));

  test('目印に乗せると中身が出て、離すと消える。枠へ移る間は消えない', async () => {
    await showPage();
    expect(bubble()).toBeNull();
    await user.hover(mark(/^01:30のメモ/));
    expect(bubble()).toHaveTextContent('実例');
    await user.unhover(mark(/^01:30のメモ/)); await user.hover(bubble()!); await wait(350);
    expect(bubble()).toHaveTextContent('実例');
    await user.unhover(bubble()!);
    await waitFor(() => expect(bubble()).toBeNull());
  });
  test('目印を押すと、離しても残る。もう一度押すか、外を押すか、Escで閉じる', async () => {
    await showPage(); const m = () => mark(/^01:30のメモ/);
    await user.click(m()); await user.unhover(m()); await wait(350);
    expect(bubble()).toHaveTextContent('実例');
    await user.hover(mark(/^00:10のメモ/)); expect(bubble()).toHaveTextContent('実例'); // 出したままの枠は、乗せただけでは替わらない
    await user.click(m()); expect(bubble()).toBeNull();
    await user.click(m()); await user.click(screen.getByText('外側')); expect(bubble()).toBeNull();
    await user.click(m()); await user.keyboard('{Escape}'); expect(bubble()).toBeNull();
  });
  test('枠の中から、場面を見る、直す、削除ができる', async () => {
    await showPage();
    await user.click(mark(/^01:30のメモ/));
    await user.click(screen.getByRole('button', { name: 'この場面を見る' }));
    expect(goTo).toHaveBeenCalledWith(90);
    await user.click(screen.getByRole('button', { name: '直す' }));
    expect(screen.getByLabelText('メモの本文')).toHaveFocus();
    await user.type(screen.getByLabelText('メモの本文'), '2'); fireEvent.change(screen.getByLabelText('時刻'), { target: { value: '5:00' } });
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(patch).toHaveBeenCalledWith(3, { timeSec: 300, body: '実例2' });
    expect(mark(/^05:00のメモ/)).toHaveStyle({ left: '50%' });
    expect(bubble()).toHaveTextContent('実例2');
    await user.click(screen.getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^05:00のメモ/ })).toBeNull());
    expect(bubble()).toBeNull();
  });
  test('近いメモは1つの目印にまとめ、時刻のないメモは「全体」にまとめる', async () => {
    list.mockResolvedValue([memo(1, null, '全体の話'), memo(2, 100, '一つ目'), memo(3, 105, '二つ目')]);
    await showPage();
    await user.click(mark(/^01:40のメモなど2件/));
    expect(within(bubble()!).getAllByRole('listitem').map(li => li.textContent)).toEqual([expect.stringContaining('一つ目'), expect.stringContaining('二つ目')]);
    await user.click(mark(/^全体/));
    expect(bubble()).toHaveTextContent('全体の話'); expect(bubble()).not.toHaveTextContent('一つ目');
    expect(within(bubble()!).queryByRole('button', { name: 'この場面を見る' })).toBeNull();
  });
  test('線の空いた所を押すと、動画のその場面へ移る。メモは書き始めない', async () => {
    await show(); pressLine(192);
    expect(goTo).toHaveBeenCalledExactlyOnceWith(192); expect(input()).not.toHaveFocus(); expect(bubble()).toBeNull();
    cleanup(); await showPage();
    await user.click(mark(/^01:30のメモ/)); expect(goTo).toHaveBeenCalledTimes(1); // 目印は、中身を出すだけ
    pressLine(300);
    expect(goTo).toHaveBeenLastCalledWith(300); expect(bubble()).toBeNull(); expect(screen.queryByLabelText('メモ')).toBeNull();
  });
  test('今の再生位置に印が付き、再生に合わせて動く。分からなければ出さない', async () => {
    const play = await show(150);
    expect(head()).toHaveStyle({ left: '25%' }); expect(head()).toHaveAccessibleName('再生位置 02:30');
    play(300.4); expect(head()).toHaveAccessibleName('再生位置 05:00');
    cleanup(); await show(0); expect(head()).toHaveStyle({ left: '0%' });
    cleanup(); await show(null); expect(head()).toBeNull();
  });
  test('整理ページでは、前回見た所に印が付く。見ていなければ出さない', async () => {
    await showPage({ positionSec: 150 }); expect(head()).toHaveStyle({ left: '25%' });
    cleanup(); await showPage(); expect(head()).toBeNull();
  });
  test('整理ページではボタンから、前回見た所の時刻で書き始める。時刻は直せ、空にもできる', async () => {
    await showPage({ positionSec: 75 });
    await user.click(mark(/^メモを追加/)); expect(timeBox()).toHaveValue('01:15'); expect(input()).toHaveFocus();
    fireEvent.change(timeBox(), { target: { value: '3:72' } }); await addMemo('ここ');
    expect(post).not.toHaveBeenCalled(); expect(within(bubble()!).getByRole('alert')).toHaveTextContent('3:12'); expect(input()).toHaveValue('ここ');
    fireEvent.change(timeBox(), { target: { value: '3:12' } }); await user.click(mark(/^追加$/));
    expect(post).toHaveBeenLastCalledWith(1, { timeSec: 192, body: 'ここ' });
    await waitFor(() => expect(bubble()).toBeNull()); expect(mark(/^03:12のメモ/)).toBeVisible();
    await user.click(mark(/^メモを追加/)); fireEvent.change(timeBox(), { target: { value: '' } }); await addMemo('全部');
    expect(post).toHaveBeenLastCalledWith(1, { timeSec: null, body: '全部' });
    cleanup(); await showPage(); await user.click(mark(/^メモを追加/)); expect(timeBox()).toHaveValue('');
  });
  test('書きかけで閉じても文と時刻が残り、続きを書ける', async () => {
    await showPage({ positionSec: 75 });
    await user.click(mark(/^メモを追加/)); fireEvent.change(timeBox(), { target: { value: '3:12' } });
    await user.type(input(), '途中'); await user.click(screen.getByText('外側'));
    expect(bubble()).toBeNull();
    await user.click(mark(/^メモの続きを書く/));
    expect(input()).toHaveValue('途中'); expect(timeBox()).toHaveValue('3:12');
  });
  test('保存できなければ、枠を閉じずに知らせる', async () => {
    post.mockRejectedValue(new Error('だめ')); await showPage();
    await user.click(mark(/^メモを追加/)); await addMemo('x');
    expect(within(bubble()!).getByRole('alert')).toHaveTextContent('だめ'); expect(input()).toHaveValue('x');
  });
  test('直しかけのメモは目印で分かり、乗せただけではカーソルを奪わない', async () => {
    localStorage.setItem('memo-draft-edit-3', JSON.stringify({ time: '1:30', body: '直しかけの文' }));
    await showPage();
    await user.hover(mark(/^01:30のメモ（直しかけ）/));
    expect(screen.getByLabelText('メモの本文')).toHaveValue('直しかけの文');
    expect(screen.getByLabelText('メモの本文')).not.toHaveFocus();
  });
  test('一覧で直しても、枠と食い違わない', async () => {
    await showPage();
    await user.click(mark(/^一覧 3件/));
    await user.click(within(document.querySelector<HTMLElement>('.memos')!).getAllByRole('button', { name: '直す' })[2]!);
    fireEvent.change(screen.getByLabelText('メモの本文'), { target: { value: '一覧で直した' } });
    await user.hover(mark(/^01:30のメモ/));
    expect(within(bubble()!).getByLabelText('メモの本文')).toHaveValue('一覧で直した');
    await user.click(mark(/^一覧 3件/)); expect(document.querySelector('.memos')).toBeNull();
  });
  test('見た所まで色が付く。長さが分からない動画でも、目印が出る', async () => {
    await showPage({ positionSec: 150 });
    expect(document.querySelector('.line > i')).toHaveStyle({ width: '25%' });
    cleanup(); await showPage({ durationSec: undefined });
    expect(mark(/^01:30のメモ/)).toBeVisible();
  });
  test('メモがなければ、一覧のボタンを出さない', async () => {
    list.mockResolvedValue([]); await showPage();
    expect(screen.queryByRole('button', { name: /^一覧/ })).toBeNull();
  });
});
