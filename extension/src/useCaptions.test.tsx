// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { Video } from './shared/types.ts';
import { api, type VideoPatch } from './api.ts';
import { useCaptions } from './useCaptions.ts';

type Page = { captions: string | null; picked: boolean };
let patches: VideoPatch[];
const restore = vi.fn(), onSaved = vi.fn(), onError = vi.fn();
const at = (captions: string | null, picked = false): Page => ({ captions, picked });
function watch(captions: string | undefined, first: Page) {
  const video = { id: 5, captions } as Video;
  const h = renderHook(({ page }) => useCaptions(video, page, restore, onSaved, onError), { initialProps: { page: first } });
  return async (page: Page) => { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); h.rerender({ page }); };
}
beforeEach(() => {
  vi.useFakeTimers(); patches = []; [restore, onSaved, onError].forEach(f => f.mockReset());
  vi.spyOn(api, 'patchVideo').mockImplementation(async (_, p) => { patches.push(p); return {} as Video; });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

test('字幕を変えたら、1回だけ覚える', async () => {
  const show = watch(undefined, at('.en'));
  await show(at('a.en>ja', true)); await show(at('a.en>ja', true)); await show(at('off', true));
  expect(patches).toEqual([{ captions: 'a.en>ja' }, { captions: 'off' }]); expect(onSaved).toHaveBeenLastCalledWith({ captions: 'off' });
});
test('字幕を一度も変えていない動画には、何もしない', async () => {
  const show = watch(undefined, at('off')); await show(at('.en')); await show(at(null));
  expect(patches).toEqual([]); expect(restore).not.toHaveBeenCalled();
});
test('覚えた字幕に戻す。読めるようになるまで待ち、戻ったら繰り返さない', async () => {
  const show = watch('.en>ja', at(null)); expect(restore).not.toHaveBeenCalled();
  await show(at('off')); expect(restore).toHaveBeenCalledExactlyOnceWith('.en>ja');
  await show(at('.en>ja')); await show(at('.en>ja'));
  expect(restore).toHaveBeenCalledTimes(1); expect(patches).toEqual([]);
});
test('戻した直後にYouTubeが別の字幕へ変えたら、もう一度戻す', async () => {
  const show = watch('off', at('.en')); await show(at('off')); await show(at('.en'));
  expect(restore).toHaveBeenCalledTimes(2);
});
test('戻せない字幕を、いつまでも試さない', async () => {
  const show = watch('.fr', at('off')); for (let i = 0; i < 60; i++) await show(at('off'));
  expect(restore.mock.calls.length).toBeLessThan(25); expect(patches).toEqual([]);
});
test('利用者が変えた後は、前の字幕に戻さない', async () => {
  const show = watch('.en>ja', at('off')); restore.mockClear();
  await show(at('.de', true)); await show(at('.de', true));
  expect(restore).not.toHaveBeenCalled(); expect(patches).toEqual([{ captions: '.de' }]);
});
test('保存できなければ知らせる', async () => {
  vi.mocked(api.patchVideo).mockRejectedValue(new Error('だめ'));
  watch(undefined, at('.en', true)); await act(async () => {}); expect(onError).toHaveBeenCalledTimes(1);
});
