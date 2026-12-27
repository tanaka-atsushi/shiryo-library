// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { ApiError } from '../api.ts';
import { useAutosave } from './useAutosave.ts';

const save = vi.fn<(v: string) => Promise<void>>();
let ui: any;
const start = () => { ui = renderHook(({ value }) => useAutosave({ value, save, delayMs: 800 }), { initialProps: { value: '' } }); };
const type = (value: string) => ui.rerender({ value });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const state = () => ui.result.current.state;
const flush = async () => { let ok; await act(async () => { ok = await ui.result.current.flush(); }); return ok; };
const saved = () => save.mock.calls.map(c => c[0]);
/** 終わりを自分で決められる保存 */
const slow = () => { let done!: () => void; save.mockImplementationOnce(() => new Promise<void>(r => { done = r; })); return () => act(async () => done()); };
beforeEach(() => { vi.useFakeTimers(); save.mockReset().mockResolvedValue(undefined); start(); });
afterEach(() => { ui.unmount(); vi.useRealTimers(); });

test('書き終えて0.8秒たつと、まとめて1度保存する', async () => {
  type('A'); await advance(700); type('AB'); await advance(700);
  expect(saved()).toEqual([]);
  expect(state()).toBe('saving');
  await advance(100);
  expect([saved(), state()]).toEqual([['AB'], 'saved']);
});
test('開いただけでは保存しない', async () => { await advance(5000); expect(saved()).toEqual([]); });
test('失敗しても、もう一度試せる', async () => {
  save.mockRejectedValueOnce(new Error());
  type('A'); await advance(800); expect(state()).toBe('failed');
  expect(await flush()).toBe(true);
  expect([saved(), state()]).toEqual([['A', 'A'], 'saved']);
});
test('失敗した後に書き足すと、自動でもう一度試す', async () => {
  save.mockRejectedValueOnce(new Error());
  type('A'); await advance(800); type('AB'); await advance(800);
  expect([saved(), state()]).toEqual([['A', 'AB'], 'saved']);
});
test('保存中に続けて書いた内容も失わず、同時には送らない', async () => {
  const finish = slow();
  type('A'); await advance(800); type('AB'); await advance(2000);
  expect(saved()).toEqual(['A']);
  await finish();
  expect([saved(), state()]).toEqual([['A', 'AB'], 'saved']);
});
test('待たずに保存を終えられ、失敗なら知らせる', async () => {
  type('A'); expect(await flush()).toBe(true); expect(saved()).toEqual(['A']);
  save.mockRejectedValueOnce(new Error());
  type('B'); expect(await flush()).toBe(false);
});
test('競合したら、上書きも再送もしない', async () => {
  save.mockRejectedValue(new ApiError('conflict', ''));
  type('A'); await advance(800); expect(state()).toBe('conflict');
  type('AB'); await advance(5000); expect(await flush()).toBe(false);
  expect(saved()).toEqual(['A']);
});
test('未保存の間だけ、閉じる前に警告し、同時に保存を試みる', async () => {
  const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  expect(leave()).toBe(false);
  type('A'); expect(leave()).toBe(true); expect(saved()).toEqual(['A']);
  await advance(0); expect(leave()).toBe(false);
});
test('保存の途中で閉じるときは、続きをすぐに送る', async () => {
  const finish = slow();
  type('A'); await advance(800); type('AB');
  window.dispatchEvent(new Event('pagehide'));
  expect(saved()).toEqual(['A', 'AB']);
  window.dispatchEvent(new Event('pagehide'));
  expect(saved()).toEqual(['A', 'AB']);
  await finish();
});
test('書いてすぐ部品が消えても保存し、続きも送る', async () => {
  const finish = slow();
  type('A'); await advance(800); type('AB'); ui.unmount();
  expect(saved()).toEqual(['A']);
  await finish();
  expect(saved()).toEqual(['A', 'AB']);
});
test('保存済みか、競合していれば、消えるときに送らない', async () => {
  type('A'); await advance(800); ui.unmount(); expect(saved()).toEqual(['A']);
  save.mockReset().mockRejectedValue(new ApiError('conflict', '')); start();
  type('B'); await advance(800); ui.unmount(); expect(saved()).toEqual(['B']);
});
test('保存していない内容から始めたら、保存する', async () => {
  ui.unmount();
  ui = renderHook(() => useAutosave({ value: '下書き', saved: '', save, delayMs: 800 }));
  await advance(800); expect(saved()).toEqual(['下書き']);
});
