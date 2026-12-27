import { currentClient, hasKey, removeKey, saveKey } from './key.ts';

const KEY = 'SECRET-SECRET-SECRET-SECRET';
let kept: Record<string, unknown>;
const setAccessLevel = vi.fn(async () => {});
beforeEach(() => {
  kept = {}; setAccessLevel.mockClear();
  vi.stubGlobal('chrome', { storage: { local: {
    setAccessLevel, get: async (k: string) => k in kept ? { [k]: kept[k] } : {},
    set: async (o: object) => { Object.assign(kept, o); }, remove: async (k: string) => { delete kept[k]; },
  } } });
});
afterEach(() => vi.unstubAllGlobals());

test('保存すると設定済みになり、前後の空白は除く', async () => {
  expect([await hasKey(), await currentClient()]).toEqual([false, null]);
  await saveKey(`  ${KEY}\n`);
  expect([await hasKey(), Object.values(kept)]).toEqual([true, [KEY]]);
  expect(await currentClient()).not.toBeNull();
  await removeKey();
  expect(await hasKey()).toBe(false);
});
test('YouTubeのページで動くコードからは読めなくしてから保存する', async () => {
  setAccessLevel.mockImplementationOnce(async () => { expect(kept).toEqual({}); });
  await saveKey(KEY);
  expect(setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
});
test('キーの形でなければ断り、エラー文に入れない', async () => {
  for (const bad of ['', 'みほん', `${KEY} ${KEY}`, 'short']) {
    const e = await saveKey(bad).catch((e: Error) => e) as Error;
    expect(e.message).toContain('APIキー');
    if (bad) expect(e.message).not.toContain(bad);
  }
  expect(kept).toEqual({});
});
