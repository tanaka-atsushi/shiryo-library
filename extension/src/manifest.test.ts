import { createHash } from 'node:crypto';
import { EXTENSION_ID } from '../../shared/extension.ts';
import manifest from '../manifest.json';

test('アプリが通すIDは、アドオンの鍵から決まるIDと同じ', () => {
  const hex = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  expect([...hex].map(x => String.fromCharCode(97 + parseInt(x, 16))).join('')).toBe(EXTENSION_ID);
});
