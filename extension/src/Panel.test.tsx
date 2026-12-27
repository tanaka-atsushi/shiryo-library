// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ImportResult, Video } from '../../shared/types.ts';
import { ApiError, api } from '../../web/src/api.ts';
import { announceToAll } from '../../web/src/store/changes.ts';
import { Panel } from './Panel.tsx';
import type { Watching } from './youtubeTab.ts';

const ID = 'M7lc1UVf-VE';
const saved = { id: 5, youtubeId: ID, customName: '自分の名前', meta: null, sourceUrl: '' } as Video;
const done: ImportResult = { added: 1, existing: 0, unavailable: 0, videoIds: [5], stopped: null };
let page: Watching | null, library: Video[];
const youtube = { read: vi.fn(async () => page), seek: vi.fn(async () => {}) };
const openLibraryPage = vi.fn();
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const show = async () => { render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} />); await wait(600); };
const click = async (name: string) => { fireEvent.click(screen.getByRole('button', { name })); await wait(600); };

beforeEach(() => {
  vi.useFakeTimers();
  page = { youtubeId: ID, title: '元の題名', time: 75.5 };
  library = [{ ...saved, id: 4, youtubeId: 'aaaaaaaaaaa' }, saved];
  vi.spyOn(api, 'videos').mockImplementation(async () => library);
  vi.spyOn(api, 'memos').mockResolvedValue([]);
  vi.spyOn(api, 'addMemo').mockImplementation(async (videoId, m) => ({ id: 9, videoId, ...m, createdAt: '', updatedAt: '' }));
  vi.spyOn(api, 'importUrl').mockImplementation(async () => { library = [saved]; return done; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); youtube.seek.mockClear(); });

test('動画を開いていなければ、使い方を示す', async () => {
  page = null; await show();
  expect(screen.getByText(/YouTubeで動画を開くと/)).toBeInTheDocument();
});
test('登録済みの動画では、今の時刻でメモを足し、押すとその場面へ移る', async () => {
  await show();
  expect(screen.getByRole('heading', { name: '自分の名前' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('メモ'), { target: { value: '要点' } });
  await click('メモを追加');
  expect(api.addMemo).toHaveBeenCalledWith(5, { timeSec: 75, body: '要点' });
  await click('01:15');
  expect(youtube.seek).toHaveBeenCalledWith(ID, 75);
});
test('未登録の動画は、ボタンで追加するとメモを書ける', async () => {
  library = []; await show();
  expect(screen.getByRole('heading', { name: '元の題名' })).toBeInTheDocument();
  expect(screen.queryByLabelText('メモ')).toBeNull();
  await click('ライブラリに追加');
  expect(api.importUrl).toHaveBeenCalledWith(`https://www.youtube.com/watch?v=${ID}`, null, 'video');
  expect(screen.getByLabelText('メモ')).toBeInTheDocument();
});
test('追加できなかった理由を示す', async () => {
  library = []; await show();
  vi.mocked(api.importUrl).mockResolvedValue({ ...done, added: 0, videoIds: [], stopped: { reason: 'key' } });
  await click('ライブラリに追加'); expect(screen.getByRole('alert')).toHaveTextContent('APIキー');
  vi.mocked(api.importUrl).mockResolvedValue({ ...done, added: 0, videoIds: [], unavailable: 1 });
  await click('ライブラリに追加'); expect(screen.getByRole('alert')).toHaveTextContent('動画の情報を読み取れませんでした');
  vi.mocked(api.importUrl).mockRejectedValue(new ApiError('full', '空きがありません'));
  await click('ライブラリに追加'); expect(screen.getByRole('alert')).toHaveTextContent('空きがありません');
});
test('保存した内容を読めなければ知らせ、もう一度読める', async () => {
  vi.mocked(api.videos).mockRejectedValue(new ApiError('internal', '処理できませんでした')); await show();
  expect(screen.getByRole('alert')).toHaveTextContent('処理できませんでした');
  expect(screen.queryByRole('button', { name: 'ライブラリに追加' })).toBeNull();
  vi.mocked(api.videos).mockResolvedValue([saved]);
  await click('もう一度読み込む');
  expect(screen.queryByRole('alert')).toBeNull(); expect(screen.getByLabelText('メモ')).toBeInTheDocument();
});
test('整理ページでの追加と削除に合わせて変わる', async () => {
  vi.useRealTimers(); library = [];
  render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} />);
  await screen.findByRole('button', { name: 'ライブラリに追加' });
  library = [saved]; announceToAll();
  expect(await screen.findByLabelText('メモ')).toBeInTheDocument();
  library = []; announceToAll();
  expect(await screen.findByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
});
test('動画を開いていなくても、整理ページを開ける', async () => {
  page = null; await show(); await click('整理ページを開く');
  expect(openLibraryPage).toHaveBeenCalled();
});
test('別の動画へ移ると切り替わり、前の動画の時刻を引き継がない', async () => {
  await show();
  page = { youtubeId: 'aaaaaaaaaaa', title: '次', time: null }; await wait(1200);
  expect(screen.getByLabelText('メモの時刻')).toHaveValue('');
  page.time = 3; await wait(1200);
  fireEvent.change(screen.getByLabelText('メモ'), { target: { value: '次の要点' } });
  await click('メモを追加');
  expect(api.addMemo).toHaveBeenCalledWith(4, { timeSec: 3, body: '次の要点' });
});
test('遅れて届いた前の動画の結果で、今の動画を上書きしない', async () => {
  let late!: (v: Video[]) => void;
  vi.mocked(api.videos).mockImplementationOnce(() => new Promise(ok => { late = ok; }));
  await show();
  page = { youtubeId: 'bbbbbbbbbbb', title: '次', time: 1 }; await wait(600);
  await act(async () => late([saved]));
  expect(screen.getByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
});
test('広告の間は、直前の時刻を使う', async () => {
  await show(); page = { ...page!, time: null }; await wait(1200);
  expect(screen.getByLabelText('メモの時刻')).toHaveValue('01:15');
});
