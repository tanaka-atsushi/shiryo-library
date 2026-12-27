import { createApp } from './app.ts';

const get = (h: Record<string, string>, deps = {}) =>
  createApp(deps).request('http://localhost:4317/api/health', { headers: h });

test('localhostは通す', async () => expect((await get({ host: 'localhost:4317' })).status).toBe(200));
test('127.0.0.1は通す', async () => expect((await get({ host: '127.0.0.1:4317' })).status).toBe(200));
test('別のHostは拒む', async () => expect((await get({ host: 'evil.example' })).status).toBe(403));
test('別のOriginは拒む', async () =>
  expect((await get({ host: 'localhost:4317', origin: 'https://evil.example' })).status).toBe(403));
test('Viteの画面は開発時だけ通す', async () => {
  const h = { host: 'localhost:5173', origin: 'http://localhost:5173' };
  expect((await get(h)).status).toBe(403);
  expect((await get(h, { dev: true })).status).toBe(200);
});
test('Refererを消さない', async () =>
  expect((await get({ host: 'localhost:4317' })).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin'));
