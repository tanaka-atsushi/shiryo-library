// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Video } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { sampleVideo } from '../sample.ts';
import type { Tab } from './detail.tsx';
import { VideoInfo } from './VideoInfo.tsx';

const user = userEvent.setup();
const openVideo = vi.fn(), onRefresh = vi.fn(), onPatch = vi.fn();
const ID = sampleVideo.youtubeId;
const show = async (over: Partial<Video> = {}, tab: Tab = 'note') => {
  await act(async () => {
    render(<VideoInfo video={{ ...sampleVideo, ...over }} themes={[]} allTags={[]} onPatch={onPatch} onTags={() => {}} onLeaveTheme={() => {}}
      onRefresh={onRefresh} onDelete={() => {}} onError={() => {}} onMemos={() => {}} onSaved={() => {}} tab={tab} onTab={() => {}}
      wide={false} onWide={() => {}} leaving={{ current: null }} openVideo={openVideo} />);
  });
};
beforeEach(() => {
  vi.spyOn(api, 'image').mockReturnValue('data:,');
  vi.spyOn(api, 'note').mockResolvedValue({ videoId: 1, rev: 1, updatedAt: '', blocks: [
    { id: 'b', kind: 'image', file: 'a.png', ratio: 0.5, timeSec: 388, caption: '図', ink: [] }] });
  vi.spyOn(api, 'memos').mockResolvedValue([{ id: 1, videoId: 1, timeSec: 75, body: '定義', createdAt: '', updatedAt: '' }]);
});
afterEach(() => { vi.restoreAllMocks(); openVideo.mockClear(); onRefresh.mockClear(); });

test('YouTubeで見るを押すと、前回の位置から開く。開いているタブの位置は動かさない', async () => {
  await show({ positionSec: 548.7 });
  await user.click(screen.getByRole('button', { name: 'YouTubeで見る' }));
  expect(openVideo).toHaveBeenCalledWith(ID, 548.7, true);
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
test('プレイヤーを読み込まず、広げて書くも出さない', async () => {
  await show();
  expect(document.querySelector('iframe, .player, script[src*="youtube"]')).toBeNull();
  expect(screen.queryByRole('button', { name: '広げて書く' })).toBeNull();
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
