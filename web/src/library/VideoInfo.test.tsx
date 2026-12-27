// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { Video } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { picture } from '../note/picture.ts';
import { sampleVideo } from '../sample.ts';
import type { Tab } from './detail.tsx';
import { VideoInfo } from './VideoInfo.tsx';

const user = userEvent.setup();
const onError = vi.fn(), leaving = { current: null as null | (() => Promise<boolean>) };
const openVideo = vi.fn(), onRefresh = vi.fn(), onPatch = vi.fn();
const ID = sampleVideo.youtubeId;
const show = async (over: Partial<Video> = {}, first: Tab = 'note') => {
  const Host = () => {
    const [tab, setTab] = useState(first);
    return (
      <VideoInfo video={{ ...sampleVideo, ...over }} themes={[]} allTags={[]} onPatch={onPatch} onTags={() => {}} onLeaveTheme={() => {}}
        onRefresh={onRefresh} onDelete={() => {}} onError={onError} onMemos={() => {}} onSaved={() => {}} tab={tab} onTab={setTab}
        leaving={leaving} openVideo={openVideo} />
    );
  };
  await act(async () => { render(<Host />); });
};
beforeEach(() => {
  vi.spyOn(api, 'image').mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, 'note').mockResolvedValue({ videoId: 1, rev: 1, updatedAt: '', blocks: [
    { id: 'b', kind: 'image', file: 'a.png', ratio: 0.5, timeSec: 388, caption: '図', ink: [] }] });
  vi.spyOn(api, 'memos').mockResolvedValue([{ id: 1, videoId: 1, timeSec: 75, body: '定義', createdAt: '', updatedAt: '' }]);
});
afterEach(() => { vi.restoreAllMocks(); openVideo.mockClear(); onError.mockClear(); onRefresh.mockClear(); });

test('YouTubeで見るを押すと、前回の位置から開く', async () => {
  await show({ positionSec: 548.7 });
  await user.click(screen.getByRole('button', { name: 'YouTubeで見る' }));
  expect(openVideo).toHaveBeenCalledWith(ID, 548.7);
});
test('画像とメモの時刻を押すと、その場面を開く', async () => {
  await show();
  await user.click(screen.getByRole('button', { name: '06:28' }));
  expect(openVideo).toHaveBeenLastCalledWith(ID, 388);
});
test('時刻メモの時刻を押すと、その場面を開く', async () => {
  await show({}, 'memo');
  await user.click(screen.getByRole('button', { name: '01:15' }));
  expect(openVideo).toHaveBeenLastCalledWith(ID, 75);
});
test('自分用の名前を付けた動画では、元の題名も見える', async () => {
  await show({ customName: 'ゼミ用' });
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('ゼミ用');
  expect(screen.getByText('元の題名: 統計学の基礎')).toBeVisible();
});
test('学びノートと時刻メモを行き来しても、書きかけが残る', async () => {
  await show({ memoCount: 2 });
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '学び' } });
  expect(screen.getByLabelText('メモ')).not.toBeVisible();
  await user.click(screen.getByRole('tab', { name: '時刻メモ 2件' }));
  expect(screen.getByLabelText('ノートの文章')).not.toBeVisible();
  fireEvent.change(screen.getByLabelText('メモ'), { target: { value: '書きかけ' } });
  await user.click(screen.getByRole('tab', { name: '学びノート' }));
  expect(screen.getByLabelText('ノートの文章')).toHaveValue('学び');
  await user.click(screen.getByRole('tab', { name: /時刻メモ/ }));
  expect(screen.getByLabelText('メモ')).toHaveValue('書きかけ');
  localStorage.clear();
});
test('時刻メモの表示中に画像を貼ると、ノートへ入れ、ノートを出す', async () => {
  vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
  vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: 'new.png' });
  await show({}, 'memo');
  const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [new File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
  await act(async () => { document.body.dispatchEvent(e); });
  expect(screen.getByRole('tab', { name: '学びノート' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByLabelText('画像の説明')).toHaveLength(2);
});
test('再生位置が分からないので、メモの時刻は空から始める', async () => {
  await show({ positionSec: 20 }, 'memo');
  expect(screen.getByLabelText('メモの時刻')).toHaveValue('');
});
test('利用不可の動画は知らせ、再確認できる', async () => {
  await show({ unavailable: true, meta: null });
  expect(screen.getByText(/非公開になったか削除されています/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: '再確認' }));
  expect(onRefresh).toHaveBeenCalled();
});
describe('同じタブで移るので、書きかけを先に守る', () => {
  const type = (text: string) => user.type(screen.getByLabelText('ノートの文章'), text);
  const watch = () => user.click(screen.getByRole('button', { name: 'YouTubeで見る' }));

  test('学びノートは、保存し終えてから移る', async () => {
    let done!: () => void;
    vi.spyOn(api, 'saveNote').mockImplementation((videoId, rev, blocks) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, blocks, updatedAt: '' }); }));
    await show(); await type('最後の一行'); await watch();
    expect(openVideo).not.toHaveBeenCalled();
    await act(async () => done());
    expect(openVideo).toHaveBeenCalledTimes(1);
  });
  test('保存できなければ、移らずに知らせる', async () => {
    vi.spyOn(api, 'saveNote').mockRejectedValue(new Error());
    await show(); await type('最後の一行'); await watch();
    expect(openVideo).not.toHaveBeenCalled();
    expect(onError.mock.lastCall![0].message).toContain('学びノートを保存できていない');
  });
  test('メモを直している途中でも移れる。直した文は残っている', async () => {
    await show({}, 'memo'); await user.click(screen.getByRole('button', { name: '直す' }));
    await user.type(screen.getByLabelText('メモの本文'), '直した文'); await watch();
    expect(openVideo).toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).toContain('直した文');
    localStorage.clear();
  });
});
