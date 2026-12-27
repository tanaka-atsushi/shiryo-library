import { keepDaily } from './daily.ts';

type Fn = (a?: any) => void;
let alarms: { name: string; periodInMinutes: number }[], on: Record<string, Fn>;
const event = (name: string) => ({ addListener: (f: Fn) => { on[name] = f; } });
beforeEach(() => {
  alarms = []; on = {};
  vi.stubGlobal('chrome', {
    alarms: {
      get: async (name: string) => alarms.find(a => a.name === name),
      create: async (name: string, o: { periodInMinutes: number }) => { alarms.push({ name, ...o }); }, onAlarm: event('alarm'),
    },
    runtime: { onStartup: event('startup'), onInstalled: event('installed') },
  });
});
afterEach(() => vi.unstubAllGlobals());

test('何度目を覚ましても、1日1回の予定は1つだけ', async () => {
  await keepDaily('refresh', vi.fn()); await keepDaily('refresh', vi.fn());
  expect(alarms).toEqual([{ name: 'refresh', periodInMinutes: 1440 }]);
});
test('Chromeの起動時、入れた直後、予定の時刻に動く。ほかの予定では動かない', async () => {
  const run = vi.fn(async () => {});
  await keepDaily('refresh', run);
  expect(run).not.toHaveBeenCalled();
  on.startup(); on.installed(); on.alarm({ name: 'refresh' }); on.alarm({ name: 'other' });
  expect(run).toHaveBeenCalledTimes(3);
});
