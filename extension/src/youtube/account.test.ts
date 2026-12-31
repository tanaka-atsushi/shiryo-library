import { logout, myPlaylists, playlistVideos } from './account.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refused = (status: number, reason: string) => json({ error: { errors: [{ reason }] } }, status);
const item = (id: string, over: object = {}) => ({
  id, snippet: { title: `一覧${id}`, channelTitle: '私', thumbnails: { medium: { url: 'm' } } }, contentDetails: { itemCount: 3 }, status: { privacyStatus: 'private' }, ...over,
});
const identity = { getAuthToken: vi.fn(), removeCachedAuthToken: vi.fn(), clearAllCachedAuthTokens: vi.fn() };
const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  for (const f of [...Object.values(identity), fetched]) f.mockReset();
  identity.getAuthToken.mockResolvedValue({ token: 'T1' });
  vi.stubGlobal('chrome', { identity }); vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

test('ログイン済みなら、自分のプレイリストを最後のページまで読む。許可の印はURLに入れない', async () => {
  fetched.mockResolvedValueOnce(json({ items: [item('A')], nextPageToken: 'N' })).mockResolvedValueOnce(json({ items: [item('B')] }));
  expect(await myPlaylists(false, 'https://y')).toEqual(['A', 'B'].map(id => ({ id, title: `一覧${id}`, channelTitle: '私', thumbnailUrl: 'm', count: 3, privacy: 'private' })));
  const urls = fetched.mock.calls.map(([u]) => new URL(u));
  expect(urls.map(u => [u.pathname, u.searchParams.get('mine'), u.searchParams.get('pageToken')])).toEqual([['/playlists', 'true', null], ['/playlists', 'true', 'N']]);
  expect(String(urls)).not.toContain('T1');
  expect(new Headers(fetched.mock.calls[0]![1]!.headers).get('authorization')).toBe('Bearer T1');
});
test('プレイリストの中身を、ログインした人として1ページずつ読む', async () => {
  fetched.mockResolvedValue(json({ items: [{ contentDetails: { videoId: 'v1' } }], nextPageToken: 'N2' }));
  expect(await playlistVideos('LL', 'N1', 'https://y')).toEqual({ videoIds: ['v1'], next: 'N2' });
  const u = new URL(fetched.mock.calls[0]![0]);
  expect([u.pathname, u.searchParams.get('playlistId'), u.searchParams.get('pageToken')]).toEqual(['/playlistItems', 'LL', 'N1']);
  expect(new Headers(fetched.mock.calls[0]![1]!.headers).get('authorization')).toBe('Bearer T1');
});
test('まだログインしていなければ、窓を出さずにnullを返す', async () => {
  identity.getAuthToken.mockRejectedValue(new Error('OAuth2 not granted or revoked.'));
  expect(await myPlaylists(false)).toBeNull();
  expect(identity.getAuthToken).toHaveBeenCalledWith({ interactive: false });
  expect(fetched).not.toHaveBeenCalled();
});
test('ログインの窓を閉じたときと、ほかの失敗を分けて知らせる', async () => {
  identity.getAuthToken.mockRejectedValueOnce(new Error('The user did not approve access.'));
  await expect(myPlaylists(true)).rejects.toThrow('ログインが終わっていません');
  identity.getAuthToken.mockRejectedValueOnce(new Error('bad client id'));
  await expect(myPlaylists(true)).rejects.toThrow('bad client id');
});
test('許可の印の期限が切れていたら、取り直して1回だけやり直す', async () => {
  identity.getAuthToken.mockResolvedValueOnce({ token: 'OLD' });
  fetched.mockResolvedValueOnce(refused(401, 'authError')).mockResolvedValueOnce(json({ items: [item('A')] }));
  expect(await myPlaylists(false)).toHaveLength(1);
  expect(identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'OLD' });
  fetched.mockReset(); fetched.mockImplementation(async () => refused(401, 'authError'));
  await expect(myPlaylists(false)).rejects.toThrow('ログインし直して');
  expect(fetched).toHaveBeenCalledTimes(2);
});
test.each([
  [403, 'accessNotConfigured', 'YouTube Data API v3'], [404, 'channelNotFound', 'チャンネル'], [403, 'quotaExceeded', '上限'], [500, 'backendError', '一時的'],
])('%i %s の理由を伝える', async (status, reason, want) => {
  fetched.mockResolvedValue(refused(status, reason));
  await expect(myPlaylists(false)).rejects.toThrow(want);
});
test('ログアウトすると、Chromeに残る許可の印を消す', async () => {
  await logout();
  expect(identity.clearAllCachedAuthTokens).toHaveBeenCalledOnce();
});
