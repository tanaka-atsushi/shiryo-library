import { createHash } from 'node:crypto';
import manifest from '../manifest.json';

// 変わると、Chromeは別のアドオンとみなし、中のデータを引き継がない
test('アドオンのIDが変わっていない', () => {
  const hex = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  expect([...hex].map(x => String.fromCharCode(97 + parseInt(x, 16))).join('')).toBe('lbhlkopjeobjalnnjkkbfjpoihnedcch');
});
