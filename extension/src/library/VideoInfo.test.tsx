// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Video } from '../shared/types.ts';
import { api } from '../api.ts';
import { type } from '../note/fieldTesting.ts';
import { picture } from '../note/picture.ts';
import { sampleVideo } from '../sample.ts';
import { mixedDoc, pictureNode } from '../testing.ts';
import { VideoInfo } from './VideoInfo.tsx';

const user = userEvent.setup();
const onError = vi.fn(), leaving = { current: null as null | (() => Promise<boolean>) };
const openVideo = vi.fn(), onRefresh = vi.fn(), onPatch = vi.fn();
const FILE = '00000001-0000-4000-8000-000000000000.png';
const ID = sampleVideo.youtubeId;
const show = async (over: Partial<Video> = {}) => {
  await act(async () => { render(
    <VideoInfo video={{ ...sampleVideo, ...over }} themes={[]} allTags={[]} onPatch={onPatch} onTags={() => {}} onJoinTheme={() => {}} onNewTheme={() => {}} onLeaveTheme={() => {}}
      onRefresh={onRefresh} onDelete={() => {}} onError={onError} onMemos={() => {}}
      leaving={leaving} openVideo={openVideo} openLink={() => {}} />); });
};
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(api, 'image').mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, 'note').mockResolvedValue({ videoId: 1, rev: 1, updatedAt: '', doc: mixedDoc(pictureNode(FILE), '') });
  vi.spyOn(api, 'memos').mockResolvedValue([{ id: 1, videoId: 1, timeSec: 75, body: '定義', createdAt: '', updatedAt: '' }]);
});
afterEach(() => { vi.restoreAllMocks(); openVideo.mockClear(); onError.mockClear(); onRefresh.mockClear(); });

test('YouTubeで見るを押すと、前回の位置から開く', async () => {
  await show({ positionSec: 548.7 });
  await user.click(screen.getByRole('button', { name: 'YouTubeで見る' }));
  expect(openVideo).toHaveBeenCalledWith(ID, 548.7);
});
test('「この動画を削除」は、「YouTubeで見る」のすぐ右にある', async () => {
  await show();
  expect(screen.getByRole('button', { name: 'YouTubeで見る' }).nextElementSibling).toBe(screen.getByRole('button', { name: 'この動画を削除' }));
});
test('時刻メモの時刻を押すと、その場面を開く', async () => {
  await show();
  await user.click(screen.getByRole('button', { name: /^01:15のメモ/ }));
  await user.click(screen.getByRole('button', { name: 'この場面を見る' }));
  expect(openVideo).toHaveBeenLastCalledWith(ID, 75);
});
test('題名はYouTubeのものだけを出し、名前を付けるボタンはない。前に付けた名前が保存に残っていても出さない', async () => {
  await show({ customName: '前に付けた名前' } as object);
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('統計学の基礎');
  expect(screen.queryByRole('button', { name: /名前/ })).toBeNull(); expect(screen.queryByText(/前に付けた名前/)).toBeNull();
});
test('時刻メモを直している途中に画像を貼ると、ノートへ入る', async () => {
  vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
  vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: FILE.replace('1', '2') });
  await show(); await user.click(screen.getByRole('button', { name: /^01:15のメモ/ })); await user.click(screen.getByRole('button', { name: '直す' }));
  const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [new File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
  await act(async () => { document.body.dispatchEvent(e); });
  expect(document.querySelectorAll('.pic')).toHaveLength(2);
});
test('利用不可の動画は知らせ、再確認できる', async () => {
  await show({ unavailable: true, meta: null });
  expect(screen.getByText(/非公開になったか削除されています/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: '再確認' }));
  expect(onRefresh).toHaveBeenCalled();
});
describe('同じタブで移るので、書きかけを先に守る', () => {
  const watch = () => user.click(screen.getByRole('button', { name: 'YouTubeで見る' }));

  test('学びノートは、保存し終えてから移る', async () => {
    let done!: () => void;
    vi.spyOn(api, 'saveNote').mockImplementation((videoId, rev, doc) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, doc, updatedAt: '' }); }));
    await show(); type('最後の一行'); await watch();
    expect(openVideo).not.toHaveBeenCalled();
    await act(async () => done());
    expect(openVideo).toHaveBeenCalledTimes(1);
  });
  test('保存できなければ、移らずに知らせる', async () => {
    vi.spyOn(api, 'saveNote').mockRejectedValue(new Error());
    await show(); type('最後の一行'); await watch();
    expect(openVideo).not.toHaveBeenCalled();
    expect(onError.mock.lastCall![0].message).toContain('学びノートを保存できていない');
  });
  test('メモを直している途中でも移れる。直した文は残っている', async () => {
    await show(); await user.click(screen.getByRole('button', { name: /^01:15のメモ/ })); await user.click(screen.getByRole('button', { name: '直す' }));
    await user.type(screen.getByLabelText('メモの本文'), '直した文'); await watch();
    expect(openVideo).toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).toContain('直した文');
  });
});
