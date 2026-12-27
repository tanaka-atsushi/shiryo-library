import { vid } from '../testing.ts';
import { createYouTubeClient, nextQuotaReset, parseDuration } from './client.ts';

const V = vid(1);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const client = (fetch: (url: string) => Promise<Response>) =>
  createYouTubeClient({ apiKey: 'SECRET', fetch: u => fetch(String(u)) });
test('キーはURLに入れず、ヘッダーで送る', async () => {
  const seen: [string, string | null][] = [];
  await createYouTubeClient({ apiKey: 'SECRET', fetch: async (u, init) => { seen.push([u, new Headers(init?.headers).get('x-goog-api-key')]); return json({ items: [] }); } }).videos([V]);
  expect(seen).toEqual([[expect.not.stringContaining('SECRET'), 'SECRET']]);
});
const failing = (status: number, reason: string, message = '') =>
  client(async () => json({ error: { code: status, message, errors: [{ reason }] } }, status));

test.each([['PT1H2M3S', 3723], ['PT15S', 15], ['PT2H', 7200], ['P1DT1S', 86401], ['P0D', null], [undefined, null]])(
  '長さ %s', (a, b) => expect(parseDuration(a)).toBe(b));
test('枠が戻るのは太平洋時間の0時', () => {
  expect(nextQuotaReset(new Date('2026-12-27T10:00:00Z')).toISOString()).toBe('2026-12-28T08:00:00.000Z');
  expect(nextQuotaReset(new Date('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-02T07:00:00.000Z');
});
test('時刻が切り替わる日でも0時になる', () => {
  expect(nextQuotaReset(new Date('2026-03-08T09:00:00Z')).toISOString()).toBe('2026-03-09T07:00:00.000Z');
  expect(nextQuotaReset(new Date('2026-11-01T08:00:00Z')).toISOString()).toBe('2026-11-02T08:00:00.000Z');
});
test('動画の情報を読み取る', async () => {
  const c = client(async () => json({ items: [{
    id: V, status: { embeddable: false }, contentDetails: { duration: 'PT10M' },
    snippet: { title: '題名', channelTitle: '局', publishedAt: '2026-01-01T00:00:00Z',
      thumbnails: { default: { url: 'd' }, medium: { url: 'm' } } },
  }] }));
  expect((await c.videos([V])).get(V)).toEqual({
    title: '題名', channelTitle: '局', publishedAt: '2026-01-01T00:00:00Z', thumbnailUrl: 'm', durationSec: 600, embeddable: false,
  });
});
test('50件ずつに分けて取得する', async () => {
  const sizes: number[] = [];
  const c = client(async u => { sizes.push(new URL(u).searchParams.get('id')!.split(',').length); return json({ items: [] }); });
  await c.videos(Array.from({ length: 120 }, (_, i) => vid(i)));
  expect(sizes).toEqual([50, 50, 20]);
});
test('プレイリストの1ページと次の印を返す', async () => {
  const c = client(async u => {
    expect(new URL(u).searchParams.get('pageToken')).toBe('T1');
    return json({ items: [{ contentDetails: { videoId: V } }], nextPageToken: 'T2' });
  });
  expect(await c.playlistPage('PL', 'T1')).toEqual({ videoIds: [V], next: 'T2' });
});
test.each([
  [403, 'quotaExceeded', 'quota'], [403, 'dailyLimitExceeded', 'quota'], [403, 'accessNotConfigured', 'key'],
  [400, 'keyInvalid', 'key'], [403, 'rateLimitExceeded', 'temporary'], [500, 'backendError', 'temporary'],
  [404, 'playlistNotFound', 'notFound'], [403, 'playlistItemsNotAccessible', 'notFound'],
])('%i %s は %s', async (status, reason, want) =>
  await expect(failing(status, reason).videos([V])).rejects.toMatchObject({ reason: want }));
test('理由の名前が違っても、文面からキーの誤りと分かる', async () =>
  await expect(failing(400, 'badRequest', 'API key not valid.').videos([V])).rejects.toMatchObject({ reason: 'key' }));
test('答えの途中で通信が切れたら、動画がないとはみなさない', async () => {
  const cut = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"items":')); c.error(new TypeError('cut')); } }));
  await expect(client(async () => cut()).videos([V])).rejects.toMatchObject({ reason: 'network' });
  await expect(client(async () => new Response('{', { status: 500 })).videos([V])).rejects.toMatchObject({ reason: 'temporary' });
});
test('通信できないときはnetworkとし、キーを漏らさない', async () => {
  const c = client(async u => { throw new TypeError(`fetch failed ${u}`); });
  const e = await c.videos([V]).catch((e: Error) => e) as Error & { reason: string };
  expect(e.reason).toBe('network');
  expect(`${e} ${e.stack} ${String(e.cause)}`).not.toContain('SECRET');
});
