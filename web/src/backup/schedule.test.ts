import { scheduler } from './schedule.ts';

const MIN = 60_000;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const make = (run = vi.fn(async () => {})) => ({ run, s: scheduler(run) });

test('最後の変更から1分後に、1回だけ取る', async () => {
  const { run, s } = make();
  s.changed(); await vi.advanceTimersByTimeAsync(0.5 * MIN); s.changed();
  await vi.advanceTimersByTimeAsync(0.9 * MIN); expect(run).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(0.2 * MIN); expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60 * MIN); expect(run).toHaveBeenCalledTimes(1);
});
test('変更が続く間は、10分に1回', async () => {
  const { run, s } = make();
  for (let i = 0; i < 25 * 12; i++) { s.changed(); await vi.advanceTimersByTimeAsync(5000); }
  expect(run).toHaveBeenCalledTimes(2);
});
test('失敗したら、次の変更でも10分は待つ', async () => {
  const { run, s } = make(vi.fn(async () => { throw new Error(); }));
  s.changed(); await vi.advanceTimersByTimeAsync(MIN); expect(run).toHaveBeenCalledTimes(1);
  s.changed(); await vi.advanceTimersByTimeAsync(9 * MIN); expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(MIN); expect(run).toHaveBeenCalledTimes(2);
});
test('やめた後は取らない', async () => {
  const { run, s } = make();
  s.changed(); s.stop(); await vi.advanceTimersByTimeAsync(60 * MIN);
  expect(run).not.toHaveBeenCalled();
});
