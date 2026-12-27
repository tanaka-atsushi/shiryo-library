// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { api } from '../api.ts';
import { useImageUrl } from './useImageUrl.ts';

const Show = ({ file }: { file: string }) => <img alt="絵" src={useImageUrl(file)} />;
const src = () => screen.getByAltText('絵').getAttribute('src');
let made: string[], released: string[];
beforeEach(() => {
  made = []; released = [];
  URL.createObjectURL = () => { made.push(`blob:${made.length}`); return made.at(-1)!; };
  URL.revokeObjectURL = u => { released.push(u); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const settle = () => act(async () => {});

test('アプリでは、置き場所のURLをそのまま使う', () => {
  render(<Show file="a.png" />);
  expect([src(), made]).toEqual(['/api/images/a.png', []]);
});
test('アドオンでは、読んだ画像のURLを作り、要らなくなったら手放す', async () => {
  vi.spyOn(api, 'image').mockResolvedValue(new Blob());
  const { rerender, unmount } = render(<Show file="a.png" />);
  expect(src()).toBeNull();
  await settle();
  expect(src()).toBe('blob:0');
  rerender(<Show file="b.png" />); await settle();
  expect([src(), released]).toEqual(['blob:1', ['blob:0']]);
  unmount();
  expect(released).toEqual(['blob:0', 'blob:1']);
});
test('読み終わる前に消えたら、URLを作らない', async () => {
  vi.spyOn(api, 'image').mockResolvedValue(new Blob());
  render(<Show file="a.png" />).unmount(); await settle();
  expect(made).toEqual([]);
});
test('画像が見つからなくても、画面は壊れない', async () => {
  vi.spyOn(api, 'image').mockRejectedValue(new Error('x'));
  render(<Show file="a.png" />); await settle();
  expect(src()).toBeNull();
});
