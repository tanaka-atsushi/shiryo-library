import { currentClient, login, logout } from './account.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const identity = { getAuthToken: vi.fn(), removeCachedAuthToken: vi.fn(), clearAllCachedAuthTokens: vi.fn() };
const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const sentTokens = () => fetched.mock.calls.map(([, init]) => new Headers(init!.headers).get('authorization'));
beforeEach(() => {
  for (const f of [...Object.values(identity), fetched]) f.mockReset();
  identity.getAuthToken.mockResolvedValue({ token: 'T1' });
  vi.stubGlobal('chrome', { identity }); vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

test('ログイン済みなら、窓を出さずに、その許可で読む', async () => {
  fetched.mockResolvedValue(json({ items: [] }));
  await (await currentClient('https://y'))!.videos(['a']);
  expect(sentTokens()).toEqual(['Bearer T1']);
  expect(identity.getAuthToken.mock.calls.every(([o]) => !o.interactive)).toBe(true);
});
test('ログインしていなければnull。つながらないだけなら、使うときにそう伝える', async () => {
  identity.getAuthToken.mockRejectedValue(new Error('OAuth2 not granted or revoked.'));
  expect(await currentClient()).toBeNull();
  identity.getAuthToken.mockRejectedValue(new Error('OAuth2 request failed: Connection failed (-106).'));
  await expect((await currentClient())!.videos(['a'])).rejects.toMatchObject({ reason: 'network' });
  expect(fetched).not.toHaveBeenCalled();
});
test('許可の印の期限が切れていたら、取り直して1回だけやり直す', async () => {
  fetched.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ items: [] }));
  const client = (await currentClient())!;
  identity.getAuthToken.mockResolvedValueOnce({ token: 'OLD' });
  await client.videos(['a']);
  expect(identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'OLD' });
  expect(sentTokens()).toEqual(['Bearer OLD', 'Bearer T1']);
  fetched.mockReset(); fetched.mockImplementation(async () => json({}, 401));
  await expect(client.videos(['a'])).rejects.toMatchObject({ reason: 'login' });
  expect(fetched).toHaveBeenCalledTimes(2);
});
test('使っている間に許可が取り消されたら、ログインが要ると伝える', async () => {
  const client = (await currentClient())!;
  identity.getAuthToken.mockRejectedValue(new Error('OAuth2 not granted or revoked.'));
  await expect(client.videos(['a'])).rejects.toMatchObject({ reason: 'login' });
});
test('ログインの窓を閉じたときと、ほかの失敗を分けて知らせる', async () => {
  await login();
  expect(identity.getAuthToken).toHaveBeenCalledWith({ interactive: true });
  identity.getAuthToken.mockRejectedValueOnce(new Error('The user did not approve access.'));
  await expect(login()).rejects.toThrow('ログインが終わっていません');
  identity.getAuthToken.mockRejectedValueOnce(new Error('bad client id'));
  await expect(login()).rejects.toThrow('bad client id');
});
test('ログアウトすると、Chromeに残る許可の印を消す', async () => {
  await logout();
  expect(identity.clearAllCachedAuthTokens).toHaveBeenCalledOnce();
});
