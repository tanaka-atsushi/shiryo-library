// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { Video } from '../../shared/types.ts';
import { api, type VideoPatch } from '../../web/src/api.ts';
import { useWatching } from './useWatching.ts';

type Page = { time: number | null; playing: boolean; ended: boolean };
let patches: VideoPatch[], video: Video;
const onError = vi.fn();
const at = (time: number | null, over: Partial<Page> = {}): Page => ({ time, playing: true, ended: false, ...over });
function watch(first: Page) {
  const h = renderHook(({ page }) => useWatching(video, page, patch => { video = { ...video, ...patch }; }, onError), { initialProps: { page: first } });
  /** 0.5秒ごとの読み取りを、秒の数だけ続ける */
  const play = async (from: number, sec: number) => {
    for (let i = 1; i <= sec * 2; i++) { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); h.rerender({ page: at(from + i / 2) }); }
  };
  return { ...h, play, show: (page: Page) => h.rerender({ page }) };
}
beforeEach(() => {
  vi.useFakeTimers(); patches = []; onError.mockReset();
  video = { id: 5, status: 'unwatched', positionSec: 0 } as Video;
  vi.spyOn(api, 'patchVideo').mockImplementation(async (_, p) => { patches.push(p); return video; });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

test('再生すると視聴中になり、5秒ごとに位置を残す', async () => {
  const { play } = watch(at(75)); await play(75, 5);
  expect(patches).toEqual([{ status: 'watching' }, { positionSec: 80 }]);
  await play(80, 5); expect(patches.at(-1)).toEqual({ positionSec: 85 });
});
test('最後まで見ると視聴済みになり、位置は0に戻る。1回だけ残す', async () => {
  const { play, show } = watch(at(590)); await play(590, 5);
  show(at(599.5, { ended: true })); show(at(600, { ended: true, playing: false }));
  expect(patches.slice(2)).toEqual([{ status: 'watched', positionSec: 0 }]);
});
test('広告中と、次の動画へ移る途中は何も残さない', async () => {
  const { show, unmount } = watch(at(null, { playing: false }));
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  show(at(null, { playing: false })); unmount();
  expect(patches).toEqual([]);
});
test('再生せずに開いているだけなら、何も残さない', async () => {
  const { show, unmount } = watch(at(30, { playing: false })); show(at(40, { playing: false })); unmount();
  expect(patches).toEqual([]);
});
test('視聴済みの動画を見直しても、視聴中には戻さない', async () => {
  video.status = 'watched';
  const { play } = watch(at(0)); await play(0, 5);
  expect(patches).toEqual([{ positionSec: 5 }]);
});
test('見終えた後にもう一度再生すると、位置をまた残す', async () => {
  const { show, play } = watch(at(599)); show(at(600, { ended: true, playing: false })); show(at(0));
  await play(0, 5);
  expect(patches).toEqual([{ status: 'watching' }, { status: 'watched', positionSec: 0 }, { positionSec: 5 }]);
});
test('止めたとき、別の動画へ移ったとき、パネルを閉じるときは、すぐ残す', async () => {
  const { show, unmount } = watch(at(10));
  show(at(12, { playing: false })); expect(patches.at(-1)).toEqual({ positionSec: 12 });
  show(at(12)); show(at(13)); window.dispatchEvent(new Event('pagehide')); expect(patches.at(-1)).toEqual({ positionSec: 13 });
  show(at(14)); unmount(); expect(patches.at(-1)).toEqual({ positionSec: 14 });
});
test('残せなければ、続けて失敗しても1回だけ知らせる', async () => {
  vi.mocked(api.patchVideo).mockRejectedValue(new Error('x'));
  const { play } = watch(at(0)); await play(0, 20);
  expect(onError).toHaveBeenCalledTimes(1);
});
