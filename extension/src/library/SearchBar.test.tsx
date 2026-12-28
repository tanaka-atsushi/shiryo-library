// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { Mock } from 'vitest';
import { api, type Found } from '../api.ts';
import { sampleVideo } from '../sample.ts';
import { SearchBar } from './SearchBar.tsx';

const videos = [sampleVideo], onFound = vi.fn(), onError = vi.fn();
let answers: Record<string, (f: Found[]) => void>, search: Mock<typeof api.search>;
const hit = (videoId: number): Found => ({ videoId, hit: null });
function Host({ list }: { list: typeof videos }) {
  const [q, setQ] = useState('');
  return <SearchBar q={q} onQ={setQ} videos={list} onFound={onFound} onError={onError} />;
}
const type = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: '検索' }), { target: { value } });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  vi.useFakeTimers(); onFound.mockReset(); onError.mockReset(); answers = {};
  search = vi.spyOn(api, 'search').mockImplementation(q => new Promise(ok => { answers[q] = ok; }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

test('検索欄を押した時点で、探す用意を始める。失敗しても、まだ知らせない', async () => {
  const prepare = vi.spyOn(api, 'prepareSearch').mockRejectedValue(new Error('だめ'));
  render(<Host list={videos} />); expect(prepare).not.toHaveBeenCalled();
  await act(async () => screen.getByRole('searchbox').focus());
  expect(prepare).toHaveBeenCalledTimes(1); expect(onError).not.toHaveBeenCalled();
});
test('打ち終えて250ミリ秒たってから、1回だけ探す', async () => {
  render(<Host list={videos} />);
  type('統'); await wait(200); type('統計'); await wait(240);
  expect(search).not.toHaveBeenCalled();
  await wait(20); expect(search.mock.calls).toEqual([['統計', videos]]);
  await act(async () => answers['統計']!([hit(1)]));
  expect(onFound).toHaveBeenLastCalledWith([hit(1)]);
});
test('遅れて届いた前の結果で上書きしない', async () => {
  render(<Host list={videos} />);
  type('古い'); await wait(250); type('新しい'); await wait(250);
  await act(async () => answers['新しい']!([hit(2)])); await act(async () => answers['古い']!([hit(1)]));
  expect(onFound.mock.calls.at(-1)).toEqual([[hit(2)]]);
});
test('消すとすぐ、探す前の一覧に戻る', async () => {
  render(<Host list={videos} />);
  type('統計'); await wait(250); type(' ');
  expect(onFound).toHaveBeenLastCalledWith(null);
  await act(async () => answers['統計']!([hit(1)])); expect(onFound).toHaveBeenLastCalledWith(null);
});
test('動画やメモが変わったら、待たずに探し直す', async () => {
  const { rerender } = render(<Host list={videos} />);
  type('統計'); await wait(250); rerender(<Host list={[...videos]} />); await wait(0);
  expect(search).toHaveBeenCalledTimes(2);
});
test('探せなければ知らせる', async () => {
  search.mockRejectedValue(new Error('x')); render(<Host list={videos} />); type('統計'); await wait(250);
  expect(onError).toHaveBeenCalled();
});
