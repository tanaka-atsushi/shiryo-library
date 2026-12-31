// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ImportResult, Theme, Video } from './shared/types.ts';
import { ApiError, api } from './api.ts';
import { type, written } from './note/fieldTesting.ts';
import { announceToAll } from './store/changes.ts';
import { Panel } from './Panel.tsx';
import { mixedDoc, pictureNode, textDoc } from './testing.ts';
import * as account from './youtube/account.ts';
import type { Watching } from './youtubeTab.ts';

const ID = 'M7lc1UVf-VE';
const saved = { id: 5, youtubeId: ID, meta: null, sourceUrl: '登録した動画のURL', status: 'unwatched', positionSec: 0, themeIds: [] as number[], tags: [] as string[] } as Video;
const done: ImportResult = { added: 1, existing: 0, unavailable: 0, videoIds: [5], stopped: null };
let page: Watching | null, library: Video[], themes: Theme[];
const youtube = { read: vi.fn(async () => page), seek: vi.fn(async (_id: string, sec: number) => { page!.time = sec; }), skip: vi.fn(async (_id: string, by: number) => { page!.time! += by; }), loop: vi.fn(async () => {}), setCaptions: vi.fn(async () => {}) };
const openLibraryPage = vi.fn(), openPicture = vi.fn();
let pressIcon = () => {};
const onIcon = (fn: () => void) => { pressIcon = fn; return () => {}; };
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const show = async () => { render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} openLink={() => {}} openPicture={openPicture} onIcon={onIcon} />); await wait(600); };
const memo = async (text: string) => {
  fireEvent.change(screen.getByLabelText('メモ'), { target: { value: text } });
  fireEvent.keyDown(screen.getByLabelText('メモ'), { key: 'Enter' }); await wait(600);
};
const head = () => screen.queryByRole('img', { name: /^再生位置/ });
const click = async (name: string) => { fireEvent.click(screen.getByRole('button', { name })); await wait(600); };

beforeEach(() => {
  vi.useFakeTimers();
  page = { youtubeId: ID, title: '元の題名', time: 75.5, playing: false, ended: false, captions: null, picked: false, loop: null };
  library = [{ ...saved, id: 4, youtubeId: 'aaaaaaaaaaa' }, saved];
  vi.spyOn(api, 'videos').mockImplementation(async () => library);
  themes = [{ id: 7, name: '研究', parentId: null, position: 0, videoCount: 0 }, { id: 8, name: '統計', parentId: null, position: 1, videoCount: 0 }];
  vi.spyOn(api, 'themes').mockImplementation(async () => themes);
  localStorage.clear();
  vi.spyOn(api, 'memos').mockResolvedValue([]);
  vi.spyOn(api, 'note').mockImplementation(async videoId => ({ videoId, rev: 0, updatedAt: '', doc: textDoc('') }));
  vi.spyOn(api, 'saveNote').mockImplementation(async (videoId, rev, doc) => ({ videoId, rev: rev + 1, doc, updatedAt: '' }));
  vi.spyOn(api, 'addMemo').mockImplementation(async (videoId, m) => ({ id: 9, videoId, ...m, createdAt: '', updatedAt: '' }));
  vi.spyOn(api, 'importUrl').mockImplementation(async () => { library = [saved]; return done; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); youtube.seek.mockClear(); youtube.skip.mockClear(); });

test('整理ページへ移る前に、再生位置を保存し終える', async () => {
  page!.playing = true;
  let saved = () => {};
  const patch = vi.spyOn(api, 'patchVideo').mockImplementation(() => new Promise(ok => { saved = () => ok({} as Video); }));
  await show(); await act(async () => saved());
  await click('整理ページ');
  expect(patch).toHaveBeenLastCalledWith(5, { positionSec: 75 });
  expect(openLibraryPage).not.toHaveBeenCalled();
  await act(async () => saved());
  expect(openLibraryPage).toHaveBeenCalled();
});
test('字幕を変えると覚え、覚えた字幕のある動画では戻す', async () => {
  const patch = vi.spyOn(api, 'patchVideo').mockResolvedValue({} as Video);
  page = { ...page!, captions: 'a.en>ja', picked: true }; await show();
  expect(patch.mock.calls).toEqual([[5, { captions: 'a.en>ja' }]]);
  cleanup(); library = [{ ...saved, captions: '.en' }]; page = { ...page!, captions: 'off', picked: false }; await show();
  expect(youtube.setCaptions).toHaveBeenCalledWith(ID, '.en');
});
test('動画を開いていなければ、使い方を示す', async () => {
  page = null; await show();
  expect(screen.getByText(/YouTubeで動画を開くと/)).toBeInTheDocument();
});
test('登録済みの動画では、今の時刻でメモを足し、押すとその場面へ移る', async () => {
  await show();
  expect(screen.getByRole('heading', { name: '登録した動画のURL' })).toBeInTheDocument();
  await memo('要点');
  expect(api.addMemo).toHaveBeenCalledWith(5, { timeSec: 75, body: '要点' });
  fireEvent.click(screen.getByRole('button', { name: /^01:15のメモ/ })); await click('この場面を見る');
  expect(youtube.seek).toHaveBeenCalledWith(ID, 75);
});
test('ループのボタンは押すたびに表示が変わり、覚えている区間と繰り返す区間を線の上に示す', async () => {
  await show(); const band = () => screen.queryByRole('img', { name: /^ループ/ });
  expect(band()).toBeNull();
  youtube.loop.mockImplementationOnce(async () => { page!.loop = { from: 75.5, to: null }; });
  await click('バッファ開始'); expect(youtube.loop).toHaveBeenCalledWith(ID);
  page!.time = 90; await wait(600);
  expect(band()).toHaveAccessibleName('ループにする区間 01:15から01:30');
  youtube.loop.mockImplementationOnce(async () => { page!.loop = { from: 75.5, to: 90 }; page!.time = 75.5; });
  await click('バッファ中'); expect(band()).toHaveAccessibleName('ループ中の区間 01:15から01:30');
  page!.time = null; page!.loop = null; await wait(600); // 広告の間
  expect(screen.getByRole('button', { name: 'ループ再生中' })).toBeInTheDocument();
  page!.time = 80; page!.loop = { from: 75.5, to: 90 };
  youtube.loop.mockImplementationOnce(async () => { page!.loop = null; page!.time = 90; });
  await click('ループ再生中'); expect(band()).toBeNull(); expect(screen.getByRole('button', { name: 'バッファ開始' })).toBeInTheDocument();
  expect(head()).toHaveAccessibleName('再生位置 01:30');
});
describe('少し戻る、少し進む', () => {
  const seconds = () => screen.getByRole('spinbutton', { name: '戻る秒数と進む秒数' });
  const set = (value: string) => fireEvent.change(seconds(), { target: { value } });
  test('はじめは5秒ずつ動き、再生位置の印もすぐ動く', async () => {
    await show(); expect(seconds()).toHaveValue(5);
    fireEvent.click(screen.getByRole('button', { name: '5秒戻る' })); await wait(0);
    expect(youtube.skip).toHaveBeenLastCalledWith(ID, -5); expect(head()).toHaveAccessibleName('再生位置 01:10');
    await click('5秒進む'); expect(youtube.skip).toHaveBeenLastCalledWith(ID, 5);
  });
  test('変えた秒数で動き、開き直しても覚えている', async () => {
    await show(); set('12'); await click('12秒戻る');
    expect(youtube.skip).toHaveBeenLastCalledWith(ID, -12);
    cleanup(); await show(); expect(seconds()).toHaveValue(12);
  });
  test.each(['', '0', '-3', '1.5', '601'])('使えない秒数「%s」では、前の秒数のまま動き、欄を離れると元に戻る', async bad => {
    await show(); set('12'); set(bad); await click('12秒進む');
    expect(youtube.skip).toHaveBeenLastCalledWith(ID, 12);
    fireEvent.blur(seconds()); expect(seconds()).toHaveValue(12);
  });
  test('覚えた値が壊れていれば、5秒にする', async () => {
    localStorage.setItem('skip-sec', 'x'); await show(); expect(seconds()).toHaveValue(5);
  });
  test('未登録の動画でも使え、動画を開いていなければ出さない', async () => {
    library = []; await show(); await click('5秒進む'); expect(youtube.skip).toHaveBeenCalledWith(ID, 5);
    page = null; await wait(600); expect(screen.queryByRole('spinbutton')).toBeNull();
  });
  test('マウスで押しても、書いている欄からカーソルを奪わない', async () => {
    await show(); expect(fireEvent.mouseDown(screen.getByRole('button', { name: '5秒戻る' }))).toBe(false);
  });
});
test('線を押すと動画のその場面へ移り、再生位置の印もすぐ動く', async () => {
  await show(); expect(head()).toHaveAccessibleName('再生位置 01:15');
  const line = document.querySelector<HTMLElement>('.line')!;
  vi.spyOn(line, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100 } as DOMRect);
  fireEvent.click(line, { clientX: 0 }); await wait(0);
  expect(youtube.seek).toHaveBeenCalledExactlyOnceWith(ID, 0);
  expect(head()).toHaveAccessibleName('再生位置 00:00');
});
test('未登録の動画は、ボタンで追加するとメモを書ける', async () => {
  library = []; await show();
  expect(screen.getByRole('heading', { name: '元の題名' })).toBeInTheDocument();
  expect(screen.queryByLabelText('メモ')).toBeNull();
  await click('ライブラリに追加');
  expect(api.importUrl).toHaveBeenCalledWith(`https://www.youtube.com/watch?v=${ID}`, null, 'video');
  expect(screen.getByLabelText('メモ')).toBeInTheDocument();
});
test('追加した動画を、その場でテーマに入れ、タグを付け、外せる', async () => {
  const change = (patch: Partial<Video>) => { library = [{ ...library[0]!, ...patch }]; return library[0]!; };
  const bulk = vi.spyOn(api, 'bulk').mockImplementation(async (_ids, c) => change({ themeIds: c.addThemeId ? [c.addThemeId] : [] }));
  const setTags = vi.spyOn(api, 'setTags').mockImplementation(async (_id, tags) => change({ tags }));
  library = []; await show();
  expect(screen.queryByLabelText('テーマに入れる')).toBeNull();
  await click('ライブラリに追加');
  fireEvent.change(screen.getByLabelText('テーマに入れる'), { target: { value: '7' } }); await wait(0);
  expect(bulk).toHaveBeenLastCalledWith([5], { addThemeId: 7 });
  expect([...screen.getByLabelText<HTMLSelectElement>('テーマに入れる').options].map(o => o.text)).toEqual(['テーマに入れる', '統計', 'テーマを追加']); // 入れたテーマは候補から消える
  fireEvent.change(screen.getByLabelText('タグを追加'), { target: { value: '重要' } });
  fireEvent.submit(screen.getByLabelText('タグを追加')); await wait(0);
  expect(setTags).toHaveBeenLastCalledWith(5, ['重要']);
  await click('テーマ「研究」から外す'); expect(bulk).toHaveBeenLastCalledWith([5], { removeThemeId: 7 });
  await click('タグ「重要」を外す'); expect(setTags).toHaveBeenLastCalledWith(5, []);
  setTags.mockRejectedValue(new ApiError('full', '空きがありません'));
  fireEvent.change(screen.getByLabelText('タグを追加'), { target: { value: 'x' } });
  fireEvent.submit(screen.getByLabelText('タグを追加')); await wait(0);
  expect(screen.getByRole('alert')).toHaveTextContent('空きがありません');
});
test('テーマが1つもなくても、メニューから作って入れられる', async () => {
  themes = []; await show();
  const create = vi.spyOn(api, 'createTheme').mockResolvedValue({ id: 9, name: '統計', parentId: null, position: 0, videoCount: 0 });
  const bulk = vi.spyOn(api, 'bulk').mockResolvedValue(undefined);
  fireEvent.change(screen.getByLabelText('テーマに入れる'), { target: { value: 'new' } });
  fireEvent.change(screen.getByLabelText('テーマの名前'), { target: { value: '統計' } });
  await click('保存');
  expect(create).toHaveBeenCalledWith('統計', null); expect(bulk).toHaveBeenCalledWith([5], { addThemeId: 9 });
  expect(screen.queryByLabelText('テーマの名前')).toBeNull();
});
test('追加できなかった理由を示す', async () => {
  library = []; await show();
  vi.mocked(api.importUrl).mockResolvedValue({ ...done, added: 0, videoIds: [], stopped: { reason: 'login' } });
  await click('ライブラリに追加'); expect(screen.getByRole('alert')).toHaveTextContent('ログインが必要');
  vi.mocked(api.importUrl).mockResolvedValue({ ...done, added: 0, videoIds: [], unavailable: 1 });
  vi.spyOn(account, 'login').mockResolvedValue();
  await click('Googleでログイン'); expect(screen.getByRole('alert')).toHaveTextContent('動画の情報を読み取れませんでした'); // ログインしたら、そのまま追加する
  expect(screen.queryByRole('button', { name: 'Googleでログイン' })).toBeNull();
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
  render(<Panel youtube={youtube} openLibraryPage={openLibraryPage} openLink={() => {}} openPicture={openPicture} onIcon={onIcon} />);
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
  page = null; await show();
  expect(document.querySelector('.panel')!.firstElementChild).toContainElement(screen.getByRole('button', { name: '整理ページ' })); // 一番上
  await click('整理ページ');
  expect(openLibraryPage).toHaveBeenCalled();
});
test('別の動画へ移ると切り替わり、前の動画の時刻を引き継がない', async () => {
  await show();
  page = { youtubeId: 'aaaaaaaaaaa', title: '次', time: null, playing: false, ended: false, captions: null, picked: false, loop: null }; await wait(1200);
  expect(head()).toBeNull();
  page.time = 3; await wait(1200);
  await memo('次の要点');
  expect(api.addMemo).toHaveBeenCalledWith(4, { timeSec: 3, body: '次の要点' });
});
test('遅れて届いた前の動画の結果で、今の動画を上書きしない', async () => {
  let late!: (v: Video[]) => void;
  vi.mocked(api.videos).mockImplementationOnce(() => new Promise(ok => { late = ok; }));
  await show();
  page = { youtubeId: 'bbbbbbbbbbb', title: '次', time: 1, playing: false, ended: false, captions: null, picked: false, loop: null }; await wait(600);
  await act(async () => late([saved]));
  expect(screen.getByRole('button', { name: 'ライブラリに追加' })).toBeInTheDocument();
});
test('広告の間は、直前の時刻を使う', async () => {
  await show(); page = { ...page!, time: null }; await wait(1200);
  expect(head()).toHaveAccessibleName('再生位置 01:15');
});
test('メモの欄とタイムラインのすぐ下に、学びノートを書ける', async () => {
  vi.mocked(api.memos).mockResolvedValue([{ id: 1, videoId: 5, timeSec: 10, body: '前のメモ', createdAt: '', updatedAt: '' }]);
  await show();
  const note = screen.getByLabelText('ノートの文章');
  const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(after(screen.getByLabelText('メモ'), note)).toBe(true);
  expect(after(screen.getByRole('button', { name: /^00:10のメモ/ }), note)).toBe(true);
  type('学び'); await wait(1000);
  expect(api.saveNote).toHaveBeenCalledWith(5, 0, textDoc('学び'));
});
test('貼った画像を押すと、別の窓で大きく開く', async () => {
  const file = '00000001-0000-4000-8000-000000000000.png';
  vi.mocked(api.note).mockImplementation(async videoId => ({ videoId, rev: 1, updatedAt: '', doc: mixedDoc(pictureNode(file), '') }));
  vi.spyOn(api, 'image').mockReturnValue(new Promise(() => {}));
  await show(); fireEvent.click(document.querySelector('.pic')!); await wait(0);
  expect(openPicture).toHaveBeenCalledExactlyOnceWith(5, file, 0);
});
test('書いてすぐ別の動画へ移っても、元の動画のノートに保存する', async () => {
  await show();
  type('移る直前');
  page = { youtubeId: 'aaaaaaaaaaa', title: '次', time: 1, playing: false, ended: false, captions: null, picked: false, loop: null }; await wait(600);
  expect(vi.mocked(api.saveNote).mock.calls).toEqual([[5, 0, textDoc('移る直前')]]);
  expect(written()).toBe('');
});
test('整理ページへは、書きかけを保存し終えてから移る。保存できなければ、移らずに知らせる', async () => {
  await show(); openLibraryPage.mockClear();
  let done!: () => void;
  vi.mocked(api.saveNote).mockImplementationOnce((videoId, rev, doc) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, doc, updatedAt: '' }); }));
  type('直前');
  await click('整理ページ'); expect(openLibraryPage).not.toHaveBeenCalled();
  await act(async () => done()); expect(openLibraryPage).toHaveBeenCalledTimes(1);
  vi.mocked(api.saveNote).mockRejectedValue(new Error());
  type('失敗');
  await click('整理ページ'); expect(openLibraryPage).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('banner')).toHaveTextContent(/学びノートを保存できていない/); // スクロールしていても見える、上の帯に出す
});
test('直している途中のメモは、別の動画や整理ページへ移っても残る', async () => {
  vi.mocked(api.memos).mockResolvedValue([{ id: 1, videoId: 5, timeSec: 10, body: '前のメモ', createdAt: '', updatedAt: '' }]);
  await show(); openLibraryPage.mockClear();
  const openMemo = () => fireEvent.click(screen.getByRole('button', { name: /^00:10のメモ/ }));
  openMemo(); await click('直す');
  fireEvent.change(screen.getByLabelText('メモの本文'), { target: { value: '直した文' } });
  page = null; await wait(600); expect(screen.queryByLabelText('メモの本文')).toBeNull();
  page = { youtubeId: ID, title: '元の題名', time: 75, playing: false, ended: false, captions: null, picked: false, loop: null }; await wait(1200); openMemo();
  expect(screen.getByLabelText('メモの本文')).toHaveValue('直した文');
  await click('整理ページ'); expect(openLibraryPage).toHaveBeenCalledTimes(1);
});
test('アイコンをもう一度押すと、書きかけを保存し終えてからパネルを閉じる。保存できなければ、閉じずに知らせる', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  await show();
  let done!: () => void;
  vi.mocked(api.saveNote).mockImplementationOnce((videoId, rev, doc) => new Promise(ok => { done = () => ok({ videoId, rev: rev + 1, doc, updatedAt: '' }); }));
  type('直前');
  await act(async () => pressIcon()); expect(close).not.toHaveBeenCalled();
  await act(async () => done()); expect(close).toHaveBeenCalledTimes(1);
  vi.mocked(api.saveNote).mockRejectedValue(new Error());
  type('失敗');
  await act(async () => pressIcon()); expect(close).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/学びノートを保存できていない/)).toBeVisible();
});
