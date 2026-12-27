// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Video } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { sampleVideo } from '../sample.ts';
import { installYT } from './fakeYT.ts';
import { problemOf } from './Player.tsx';
import { VideoDetail } from './VideoDetail.tsx';

let yt: ReturnType<typeof installYT>, videos: Video[], patch: any;
const onError = vi.fn(), onRefresh = vi.fn(), onPatch = vi.fn();
const view = (id: number) => {
  const video = videos.find(v => v.id === id)!;
  return <VideoDetail key={id} video={video} themes={[]} allTags={[]} onPatch={onPatch} onTags={() => {}} onLeaveTheme={() => {}}
    onRefresh={onRefresh} onDelete={() => {}} onError={onError} onMemos={() => {}}
    onSaved={p => { videos = videos.map(v => v.id === id ? { ...v, ...p } : v); ui.rerender(view(shown)); }} />;
};
let ui: ReturnType<typeof render>, shown = 1;
const show = async (over: Partial<Video> = {}) => {
  shown = 1;
  videos = [{ ...sampleVideo, ...over }, { ...sampleVideo, id: 2, youtubeId: 'v0000000002' }];
  await act(async () => { ui = render(view(1)); });
};
const patchedIds = () => patch.mock.calls.map((c: any[]) => c[0]);

beforeEach(() => {
  vi.useFakeTimers();
  yt = installYT();
  patch = vi.spyOn(api, 'patchVideo').mockResolvedValue(sampleVideo);
  vi.spyOn(api, 'memos').mockResolvedValue([]);
  onError.mockClear(); onRefresh.mockClear(); onPatch.mockClear();
});
afterEach(() => { ui?.unmount(); yt.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

test.each([[101, 'blocked'], [150, 'blocked'], [100, 'gone'], [5, 'other'], [153, 'other']])('エラー%iは%s', (code, want) =>
  expect(problemOf(code)).toBe(want));

test('5秒ごとと停止時に位置を保存', async () => {
  await show(); await yt.ready(); await yt.play();
  await yt.advance(5000);
  expect(patch.mock.calls).toEqual([[1, { status: 'watching' }], [1, { positionSec: 5 }]]);
  await yt.advance(2000); await yt.pause();
  expect(patch).toHaveBeenLastCalledWith(1, { positionSec: 7 });
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
  expect(patch).toHaveBeenCalledTimes(3);
});
test('最後まで見たら視聴済みにし、次は最初から始める', async () => {
  await show(); await yt.ready(); await yt.play(); await yt.advance(5000); await yt.end();
  expect(patch).toHaveBeenLastCalledWith(1, { status: 'watched', positionSec: 0 });
  const calls = patch.mock.calls.length;
  window.dispatchEvent(new Event('pagehide'));
  expect(patch).toHaveBeenCalledTimes(calls);
});
test('視聴済みを見直しても視聴中へ戻さない', async () => {
  await show({ status: 'watched' }); await yt.ready(); await yt.play();
  expect(patch).not.toHaveBeenCalled();
});
test('前回の続きから始める', async () => {
  await show({ positionSec: 83.6 });
  expect(yt.last().opts).toMatchObject({ videoId: 'v0000000001', playerVars: { start: 83 } });
});
test('動画を切り替えると、離れた位置を元の動画へ1度だけ残す', async () => {
  await show(); await yt.ready(); await yt.play();
  yt.last().time = 3;
  patch.mockClear();
  shown = 2;
  await act(async () => ui.rerender(view(2)));
  expect(patch.mock.calls).toEqual([[1, { positionSec: 3 }, true]]);
  patch.mockClear();
  await yt.ready(); await yt.play(); await yt.advance(5000);
  expect(new Set(patchedIds())).toEqual(new Set([2]));
});
test('タブを閉じるときも位置を残す', async () => {
  await show(); await yt.ready(); await yt.play();
  yt.last().time = 4;
  window.dispatchEvent(new Event('pagehide'));
  expect(patch).toHaveBeenLastCalledWith(1, { positionSec: 4 }, true);
});
test('保存に失敗し続けても、知らせるのは1度だけ', async () => {
  await show(); patch.mockRejectedValue(new Error('x'));
  await yt.ready(); await yt.play(); await yt.advance(5000); await yt.advance(5000);
  expect(onError).toHaveBeenCalledTimes(1);
});
test('埋め込み不可なら読み込まず、YouTubeで開くを出す', async () => {
  await show({ meta: { ...sampleVideo.meta!, embeddable: false } });
  expect(yt.Player).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'YouTubeで開く' })).toBeVisible();
});
test('再生中に消えた動画と分かったら、再確認できる', async () => {
  await show(); await yt.fail(100);
  expect(yt.last().destroy).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '再確認' }));
  expect(onRefresh).toHaveBeenCalled();
});
test('プレイヤーが10秒で使えなければ知らせ、もう一度読み込める', async () => {
  yt.remove();
  await show();
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(screen.getByText(/ネット接続を確かめて/)).toBeVisible();
  yt = installYT();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' })); });
  expect(yt.Player).toHaveBeenCalledTimes(1);
});

describe('自分用の名前', () => {
  const heading = () => screen.getByRole('heading', { level: 2 });
  const edit = (button: string, text: string) => {
    fireEvent.click(screen.getByRole('button', { name: button }));
    fireEvent.change(screen.getByLabelText('自分用の名前'), { target: { value: text } });
  };
  test('題名の場所で付けられ、元の題名も残って見える', async () => {
    await show();
    edit('自分用の名前を付ける', ' ゼミ用 ');
    fireEvent.submit(screen.getByLabelText('自分用の名前'));
    expect(onPatch.mock.calls).toEqual([[{ customName: 'ゼミ用' }]]);
    expect(heading()).toHaveTextContent('ゼミ用');
    expect(screen.getByText('元の題名: 統計学の基礎')).toBeVisible();
  });
  test('空にすると元の題名へ戻る', async () => {
    await show({ customName: 'ゼミ用' });
    fireEvent.click(screen.getByRole('button', { name: '自分用の名前を直す' }));
    expect(screen.getByLabelText('自分用の名前')).toHaveValue('ゼミ用');
    fireEvent.change(screen.getByLabelText('自分用の名前'), { target: { value: '' } });
    fireEvent.blur(screen.getByLabelText('自分用の名前'));
    expect(onPatch.mock.calls).toEqual([[{ customName: null }]]);
    expect(heading()).toHaveTextContent('統計学の基礎');
  });
  test('Escでやめ、変換中のEscでは閉じない', async () => {
    await show();
    edit('自分用の名前を付ける', 'x');
    fireEvent.keyDown(screen.getByLabelText('自分用の名前'), { key: 'Escape', isComposing: true });
    fireEvent.keyDown(screen.getByLabelText('自分用の名前'), { key: 'Escape' });
    expect(screen.queryByLabelText('自分用の名前')).toBeNull();
    expect(onPatch).not.toHaveBeenCalled();
  });
  test('変えずに閉じれば保存しない', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: '自分用の名前を付ける' }));
    fireEvent.blur(screen.getByLabelText('自分用の名前'));
    expect(onPatch).not.toHaveBeenCalled();
  });
});
