import { EXTENSION_ID } from '../shared/extension.ts';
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
test('localhostで開いた画面は、操作部分が出る127.0.0.1へ移す', async () => {
  const open = (path: string, host: string) => createApp({ port: 4317 }).request(`http://${host}${path}`, { headers: { host } });
  const moved = await open('/?a=1', 'localhost:4317');
  expect([moved.status, moved.headers.get('location')]).toEqual([302, 'http://127.0.0.1:4317/?a=1']);
  expect((await open('//evil.example/x', 'localhost:4317')).headers.get('location')).toMatch(/^http:\/\/127\.0\.0\.1:4317\//);
  expect((await open('/', '127.0.0.1:4317')).status).not.toBe(302);
  expect((await open('/api/health', 'localhost:4317')).status).toBe(200);
});
test('連携アドオンだけを通し、ほかのアドオンは拒む', async () => {
  const from = (id: string) => get({ host: '127.0.0.1:4317', origin: `chrome-extension://${id}` });
  expect((await from(EXTENSION_ID)).status).toBe(200);
  expect((await from('a'.repeat(32))).status).toBe(403);
});
