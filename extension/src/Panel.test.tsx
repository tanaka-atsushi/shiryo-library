// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ImportResult, Video } from '../../shared/types.ts';
import { ApiError, api } from '../../web/src/api.ts';
import { picture } from '../../web/src/note/picture.ts';
import { announceToAll } from '../../web/src/store/changes.ts';
import { Panel } from './Panel.tsx';
import type { Watching } from './youtubeTab.ts';

const ID = 'M7lc1UVf-VE';
const saved = { id: 5, youtubeId: ID, customName: '自分の名前', meta: null, sourceUrl: '', status: 'unwatched', positionSec: 0 } as Video;
const done: ImportResult = { added: 1, existing: 0, unavailable: 0, videoIds: [5], stopped: null };
let page: Watching | null, library: Video[];
const youtube = { read: vi.fn(async () => page), seek: vi.fn(async () => {}) };
const openLibraryPage = vi.fn();
let pressIcon = () => {};
const onIcon = (fn: () => void) => { pressIcon = fn; return () => {}; };
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const show = async () => { render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} onIcon={onIcon} />); await wait(600); };
const click = async (name: string) => { fireEvent.click(screen.getByRole('button', { name })); await wait(600); };

beforeEach(() => {
  vi.useFakeTimers();
  page = { youtubeId: ID, title: '元の題名', time: 75.5, playing: false, ended: false };
  library = [{ ...saved, id: 4, youtubeId: 'aaaaaaaaaaa' }, saved];
  vi.spyOn(api, 'videos').mockImplementation(async () => library);
  localStorage.clear();
  vi.spyOn(api, 'memos').mockResolvedValue([]);
  vi.spyOn(api, 'note').mockImplementation(async videoId => ({ videoId, rev: 0, updatedAt: '', blocks: [{ id: 'a', kind: 'text', text: '' }] }));
  vi.spyOn(api, 'saveNote').mockImplementation(async (videoId, rev, blocks) => ({ videoId, rev: rev + 1, blocks, updatedAt: '' }));
  vi.spyOn(api, 'addMemo').mockImplementation(async (videoId, m) => ({ id: 9, videoId, ...m, createdAt: '', updatedAt: '' }));
  vi.spyOn(api, 'importUrl').mockImplementation(async () => { library = [saved]; return done; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); youtube.seek.mockClear(); });

test('整理ページへ移る前に、再生位置を保存し終える', async () => {
  page!.playing = true;
  let saved = () => {};
  const patch = vi.spyOn(api, 'patchVideo').mockImplementation(() => new Promise(ok => { saved = () => ok({} as Video); }));
  await show(); await act(async () => saved());
  await click('整理ページを開く');
  expect(patch).toHaveBeenLastCalledWith(5, { positionSec: 75 });
  expect(openLibraryPage).not.toHaveBeenCalled();
  await act(async () => saved());
  expect(openLibraryPage).toHaveBeenCalled();
});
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
  render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} onIcon={onIcon} />);
  await screen.findByRole('button', { name: 'ライブラリに追加' });
  library = [saved]; announceToAll();
  expect(await screen.findByLabelText('メモ')).toBeInTheDocument();
  library = []; announceToAll();
  expect(await screen.findByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
});
test('再生中の動画が整理ページで削除されたら、エラーではなく、追加のボタンを出す', async () => {
  page!.playing = true;
  vi.spyOn(api, 'patchVideo').mockImplementation(async () => {
    if (!library.length) throw new ApiError('notFound', '動画が見つかりません');
    return saved;
  });
  await show();
  library = []; page = { ...page!, time: 90 }; await wait(6000);
  expect(screen.getByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});
test('動画を開いていなくても、整理ページを開ける', async () => {
  page = null; await show(); await click('整理ページを開く');
  expect(openLibraryPage).toHaveBeenCalled();
});
test('別の動画へ移ると切り替わり、前の動画の時刻を引き継がない', async () => {
  await show();
  page = { youtubeId: 'aaaaaaaaaaa', title: '次', time: null, playing: false, ended: false }; await wait(1200);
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
  page = { youtubeId: 'bbbbbbbbbbb', title: '次', time: 1, playing: false, ended: false }; await wait(600);
  await act(async () => late([saved]));
  expect(screen.getByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
});
test('広告の間は、直前の時刻を使う', async () => {
  await show(); page = { ...page!, time: null }; await wait(1200);
  expect(screen.getByLabelText('メモの時刻')).toHaveValue('01:15');
});
test('「メモを追加」のすぐ下に、学びノートを書ける', async () => {
  vi.mocked(api.memos).mockResolvedValue([{ id: 1, videoId: 5, timeSec: 10, body: '前のメモ', createdAt: '', updatedAt: '' }]);
  await show();
  const note = screen.getByLabelText('ノートの文章');
  const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(after(screen.getByRole('button', { name: 'メモを追加' }), note)).toBe(true);
  expect(after(note, screen.getByText('前のメモ'))).toBe(true);
  fireEvent.change(note, { target: { value: '学び' } }); await wait(1000);
  expect(api.saveNote).toHaveBeenCalledWith(5, 0, [{ id: 'a', kind: 'text', text: '学び' }]);
});
test('貼った画像に、今の再生時刻が付く', async () => {
  vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
  vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: 'x.png' });
  vi.spyOn(api, 'image').mockReturnValue(new Promise(() => {}));
  await show();
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { files: [new File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
  await act(async () => { document.body.dispatchEvent(e); }); await wait(1000);
  expect(vi.mocked(api.saveNote).mock.lastCall![2]).toContainEqual(expect.objectContaining({ kind: 'image', timeSec: 75 }));
});
test('書いてすぐ別の動画へ移っても、元の動画のノートに保存する', async () => {
  await show();
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '移る直前' } });
  page = { youtubeId: 'aaaaaaaaaaa', title: '次', time: 1, playing: false, ended: false }; await wait(600);
  expect(vi.mocked(api.saveNote).mock.calls).toEqual([[5, 0, [{ id: 'a', kind: 'text', text: '移る直前' }]]]);
  expect(screen.getByLabelText('ノートの文章')).toHaveValue('');
});
test('整理ページへは、書きかけを保存し終えてから移る。保存できなければ、移らずに知らせる', async () => {
  await show(); openLibraryPage.mockClear();
  let done!: () => void;
  vi.mocked(api.saveNote).mockImplementationOnce((videoId, rev, blocks) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, blocks, updatedAt: '' }); }));
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '直前' } });
  await click('整理ページを開く'); expect(openLibraryPage).not.toHaveBeenCalled();
  await act(async () => done()); expect(openLibraryPage).toHaveBeenCalledTimes(1);
  vi.mocked(api.saveNote).mockRejectedValue(new Error());
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '失敗' } });
  await click('整理ページを開く'); expect(openLibraryPage).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/学びノートを保存できていない/)).toBeVisible();
});
test('直している途中のメモは、別の動画や整理ページへ移っても残る', async () => {
  vi.mocked(api.memos).mockResolvedValue([{ id: 1, videoId: 5, timeSec: 10, body: '前のメモ', createdAt: '', updatedAt: '' }]);
  await show(); openLibraryPage.mockClear(); await click('直す');
  fireEvent.change(screen.getByLabelText('メモの本文'), { target: { value: '直した文' } });
  page = null; await wait(600); expect(screen.queryByLabelText('メモの本文')).toBeNull();
  page = { youtubeId: ID, title: '元の題名', time: 75, playing: false, ended: false }; await wait(1200);
  expect(screen.getByLabelText('メモの本文')).toHaveValue('直した文');
  await click('整理ページを開く'); expect(openLibraryPage).toHaveBeenCalledTimes(1);
});
test('アイコンをもう一度押すと、書きかけを保存し終えてからパネルを閉じる。保存できなければ、閉じずに知らせる', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  await show();
  let done!: () => void;
  vi.mocked(api.saveNote).mockImplementationOnce((videoId, rev, blocks) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, blocks, updatedAt: '' }); }));
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '直前' } });
  await act(async () => pressIcon()); expect(close).not.toHaveBeenCalled();
  await act(async () => done()); expect(close).toHaveBeenCalledTimes(1);
  vi.mocked(api.saveNote).mockRejectedValue(new Error());
  fireEvent.change(screen.getByLabelText('ノートの文章'), { target: { value: '失敗' } });
  await act(async () => pressIcon()); expect(close).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/学びノートを保存できていない/)).toBeVisible();
});
