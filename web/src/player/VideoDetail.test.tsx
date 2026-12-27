// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Video } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { sampleVideo } from '../sample.ts';
import { installYT } from './fakeYT.ts';
import { problemOf } from './Player.tsx';
import { picture } from '../note/picture.ts';
import { VideoDetail, type Tab } from './VideoDetail.tsx';

let yt: ReturnType<typeof installYT>, videos: Video[], patch: any;
let tab: Tab = 'note';
const onWide = vi.fn(), onError = vi.fn(), onRefresh = vi.fn(), onPatch = vi.fn();
const view = (id: number) => {
  const video = videos.find(v => v.id === id)!;
  return <VideoDetail key={id} video={video} themes={[]} allTags={[]} onPatch={onPatch} onTags={() => {}} onLeaveTheme={() => {}}
    onRefresh={onRefresh} onDelete={() => {}} onError={onError} onMemos={() => {}} tab={tab} onTab={t => { tab = t; ui.rerender(view(shown)); }}
    wide={false} onWide={onWide} leaving={{ current: null }}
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
  tab = 'note';
  yt = installYT();
  vi.spyOn(api, 'note').mockResolvedValue({ videoId: 1, rev: 0, blocks: [{ id: 'a', kind: 'text', text: '' }], updatedAt: '' });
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

describe('ノートとメモの切り替え', () => {
  const pick = (name: RegExp) => act(async () => { fireEvent.click(screen.getByRole('tab', { name })); });
  test('最初は学びノートを出し、時刻メモへ移って戻っても書きかけが残る', async () => {
    await show({ memoCount: 2 });
    fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '学び' } });
    expect(screen.getByLabelText('メモ')).not.toBeVisible();
    await pick(/^時刻メモ 2件$/);
    expect(screen.getByLabelText('ノートの文章')).not.toBeVisible();
    fireEvent.change(screen.getByLabelText('メモ'), { target: { value: '書きかけ' } });
    await pick(/学びノート/);
    expect(screen.getByLabelText('ノートの文章')).toHaveValue('学び');
    await pick(/時刻メモ/);
    expect(screen.getByLabelText('メモ')).toHaveValue('書きかけ');
  });
  test('時刻メモの表示中に画像を貼ると、今の時刻を付けてノートへ入れ、ノートを出す', async () => {
    vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
    vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: 'new.png' });
    await show(); await yt.ready(); await yt.play(); yt.last().time = 65.9; await yt.pause();
    await pick(/時刻メモ/);
    const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }),
      { clipboardData: { files: [new File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
    await act(async () => { document.body.dispatchEvent(e); });
    expect(screen.getByRole('button', { name: '01:05' })).toBeVisible();
  });
  test('「広げて書く」を押せる', async () => {
    await show(); fireEvent.click(screen.getByRole('button', { name: '広げて書く' }));
    expect(onWide).toHaveBeenCalledWith(true);
  });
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

describe('映像の下の操作バー', () => {
  const button = (name: string) => screen.getByRole('button', { name });
  const click = (name: string) => act(async () => { fireEvent.click(button(name)); });
  const bar = () => screen.getByLabelText<HTMLInputElement>('再生位置');
  const start = async () => { await show(); await yt.ready(); await yt.play(); await yt.advance(10_000); };

  test('準備ができるまで押せず、再生と停止を切り替える', async () => {
    await show();
    expect(button('再生')).toBeDisabled();
    await yt.ready(); await yt.advance(300);
    await click('再生');
    expect(yt.last().playVideo).toHaveBeenCalledTimes(1);
    await yt.play(); await yt.advance(300);
    await click('停止');
    expect(yt.last().pauseVideo).toHaveBeenCalledTimes(1);
    await yt.pause(); await yt.advance(300);
    expect(button('再生')).toBeEnabled();
  });
  test('コマ送りは止めてから動かし、続けて押した分だけ進む', async () => {
    await start();
    await click('コマ送り');
    expect(yt.last().pauseVideo).toHaveBeenCalledTimes(1);
    await yt.pause();
    yt.last().time = 10; // 移動の直後は、古い位置が返ることがある
    await click('コマ送り'); await click('コマ戻し'); await click('コマ送り');
    expect(yt.last().seekTo.mock.calls.at(-1)[0]).toBeCloseTo(10 + 2 / 30, 3);
    expect(yt.last().playVideo).not.toHaveBeenCalled();
  });
  test('コマ戻しは0秒より前へ行かない', async () => {
    await show(); await yt.ready(); await yt.play(); await yt.pause(); await yt.advance(0);
    yt.last().time = 0;
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    await click('コマ戻し');
    expect(yt.last().seekTo).toHaveBeenLastCalledWith(0, true);
  });
  test('位置を動かす。引いている間は先読みせず、放したら確定する', async () => {
    await start();
    expect(bar()).toHaveValue('10');
    expect(screen.getByText('00:10 / 10:00')).toBeVisible();
    fireEvent.pointerDown(bar());
    fireEvent.change(bar(), { target: { value: '200' } });
    expect(yt.last().seekTo).toHaveBeenLastCalledWith(200, false);
    fireEvent.pointerUp(bar());
    expect(yt.last().seekTo).toHaveBeenLastCalledWith(200, true);
    fireEvent.change(bar(), { target: { value: '201' } }); // キーボード
    expect(yt.last().seekTo).toHaveBeenLastCalledWith(201, true);
    await yt.pause(); // 動かした位置も、止めたときに保存する
    expect(patch).toHaveBeenLastCalledWith(1, { positionSec: 201 });
  });
  test('速度を変え、プレイヤー側で変えた速度も映す', async () => {
    await start();
    fireEvent.change(screen.getByLabelText('再生速度'), { target: { value: '0.25' } });
    expect(yt.last().setPlaybackRate).toHaveBeenLastCalledWith(0.25);
    yt.last().rate = 1.5; await yt.advance(300);
    expect(screen.getByLabelText('再生速度')).toHaveValue('1.5');
  });
  test('アプリ内で再生できない動画には出さない', async () => {
    await show({ unavailable: true });
    expect(screen.queryByLabelText('再生位置')).toBeNull();
  });
});

describe('映像の上のマウス', () => {
  const box = () => document.querySelector<HTMLElement>('.player')!;
  const reaches = () => box().dataset.mouse === 'on'; // プレイヤーにマウスの動きが届くか
  const at = (clientX: number, clientY: number) => fireEvent.mouseMove(box(), { clientX, clientY });
  const start = async () => {
    await show(); await yt.ready();
    box().getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 360, width: 640, height: 360 }) as DOMRect;
    expect(reaches()).toBe(true); // 再生前と広告中は、そのまま届ける
    await yt.play();
  };
  test('再生中は、下のほうと右上でだけ届く', async () => {
    await start();
    at(300, 150); expect(reaches()).toBe(false);
    at(300, 330); expect(reaches()).toBe(true);
    fireEvent.mouseLeave(box()); expect(reaches()).toBe(false);
    at(600, 20); expect(reaches()).toBe(true);
    fireEvent.mouseLeave(box());
    at(100, 20); expect(reaches()).toBe(false);
  });
  test('下から映像の中ほどへ戻ると、届かなくなる', async () => {
    await start();
    at(300, 330);
    await yt.advance(510); expect(reaches()).toBe(false); // 位置を知るため、一瞬だけ受け取る
    at(300, 150); await yt.advance(100); expect(reaches()).toBe(false);
    at(300, 330); await yt.advance(510);
    await yt.advance(50); expect(reaches()).toBe(true); // 動いていなければ、すぐ戻す
    await yt.pause();
  });
  const pressInside = async () => {
    const inner = box().querySelector('iframe') ?? box().appendChild(document.createElement('iframe'));
    inner.tabIndex = 0; inner.focus();
    window.dispatchEvent(new Event('blur'));
    await yt.advance(10);
  };
  test('設定を開いたら、離れるまで届け続ける。下から素早く移って押しても同じ', async () => {
    await start();
    at(300, 330); // 右上へ移ったことは、まだ分かっていない
    await pressInside(); await yt.advance(5000);
    expect(reaches()).toBe(true);
    await yt.advance(510); expect(reaches()).toBe(true);
    fireEvent.mouseLeave(box()); expect(reaches()).toBe(false);
    await yt.pause();
  });
  test('タイムバーで位置を動かしたときは、中ほどへ戻ると届かなくなる', async () => {
    await start();
    at(300, 330);
    await pressInside();
    await act(async () => yt.last().opts.events.onStateChange({ data: 3 }));
    await yt.play();
    await yt.advance(505); expect(reaches()).toBe(false);
    at(300, 150); await yt.advance(100); expect(reaches()).toBe(false);
    await yt.pause();
  });
  test('停止中は、下でも右上でも届かない', async () => {
    await start(); await yt.advance(300); await yt.pause();
    at(300, 330); expect(reaches()).toBe(false);
    at(590, 20); expect(reaches()).toBe(false);
  });
  test('設定を開いた後、離れた知らせが来なくても、映像の外でマウスが動けば届かなくなる', async () => {
    await start();
    at(300, 330);
    await pressInside(); await yt.advance(2000);
    expect(reaches()).toBe(true);
    fireEvent.mouseMove(document.body);
    expect(reaches()).toBe(false);
    await yt.pause();
  });
  test('映像を押すと停止と再生を切り替える', async () => {
    await start();
    fireEvent.click(box(), { clientX: 300, clientY: 150 });
    expect(yt.last().pauseVideo).toHaveBeenCalledTimes(1);
    await yt.pause();
    fireEvent.click(box(), { clientX: 300, clientY: 150 });
    expect(yt.last().playVideo).toHaveBeenCalledTimes(1);
  });
  test('読み込み待ちでは変えず、見終わったらプレイヤーに任せる', async () => {
    await start(); at(300, 150);
    await act(async () => yt.last().opts.events.onStateChange({ data: 3 }));
    expect(reaches()).toBe(false);
    await yt.end(); expect(reaches()).toBe(true);
  });
});
