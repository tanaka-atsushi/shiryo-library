// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { NoteBlock } from '../../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import { announceToAll } from '../store/changes.ts';
import { draftImages } from './draft.ts';
import { NoteEditor } from './NoteEditor.tsx';
import { picture } from './picture.ts';

const realTimeout = globalThis.setTimeout;
const player = { time: 388.9 as number | null };
const goTo = vi.fn(), onChanged = vi.fn(), onShow = vi.fn(), onInk = vi.fn();
const leaving = { current: null as null | (() => Promise<boolean>) };
let ui: ReturnType<typeof render>, put: any, get: any, upload: any, rev = 0;
const text = (id: string, t: string): NoteBlock => ({ id, kind: 'text', text: t });
const pic = (id: string, over = {}): NoteBlock => ({ id, kind: 'image', file: 'x.png', ratio: 0.5, timeSec: 90, caption: '図', ink: [], ...over });
const given = (blocks: NoteBlock[], r = 3) => { rev = r; get.mockResolvedValue({ videoId: 1, rev: r, blocks, updatedAt: '' }); };
const show = async (hasNote = false) => {
  await act(async () => { ui = render(<NoteEditor videoId={1} hasNote={hasNote} leaving={leaving} getTime={() => player.time} goTo={goTo} onChanged={onChanged} onShow={onShow} onInk={onInk} />); });
};
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** 別の画面の知らせは、時計を止めていても本物の時間で届く */
const heard = async () => { await act(async () => { await new Promise(ok => realTimeout(ok, 50)); }); await advance(200); };
const boxes = () => screen.getAllByLabelText('ノートの文章');
const type = (value: string, i = 0) => fireEvent.change(boxes()[i]!, { target: { value } });
const file = (kind = 'image/png', size = 10) => { const f = new File(['x'], 'a.png', { type: kind }); Object.defineProperty(f, 'size', { value: size }); return f; };
const paste = (files: File[], over: { target?: Element; text?: string } = {}) => act(async () => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { files, getData: () => over.text ?? '' } });
  (over.target ?? document.body).dispatchEvent(e);
});
const pasteAt = async (i: number) => { act(() => boxes()[i]!.focus()); await paste([file()]); };
const last = (): NoteBlock[] => put.mock.lastCall[2];
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

beforeEach(() => {
  vi.useFakeTimers(); player.time = 388.9; [goTo, onChanged, onShow].forEach(f => f.mockClear());
  get = vi.spyOn(api, 'note'); given([text('a', '')], 0);
  put = vi.spyOn(api, 'saveNote').mockImplementation(async (videoId, base, blocks) => {
    if (base !== rev) throw new ApiError('conflict', '');
    return { videoId, rev: ++rev, blocks, updatedAt: '' };
  });
  upload = vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: 'new.png' });
  vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
});
afterEach(() => { ui.unmount(); vi.useRealTimers(); vi.restoreAllMocks(); });

test('書いた文章を、続きの版として保存する', async () => {
  await show(); type('A'); await advance(800); type('AB'); await advance(800);
  expect(put.mock.calls.map((c: any[]) => [c[0], c[1], c[2][0].text])).toEqual([[1, 0, 'A'], [1, 1, 'AB']]);
  expect(screen.getByText('保存しました')).toBeVisible();
});
test('貼った画像は書いている文章の直後に入り、時刻が付く', async () => {
  await show(); await pasteAt(0); await advance(800);
  expect(last().map(b => b.kind)).toEqual(['text', 'image', 'text']);
  expect(last()[1]).toMatchObject({ file: 'new.png', timeSec: 388, ratio: 0.5, caption: '', ink: [] });
  expect(screen.getByLabelText('画像の説明')).toHaveFocus();
  expect(onShow).toHaveBeenCalled();
});
test('文章の間に貼ると、間に入り、空の文章を増やさない', async () => {
  given([text('a', '1'), text('b', '2')]); await show(); await pasteAt(0); await advance(800);
  expect(last().map(b => b.kind === 'text' ? b.text : b.file)).toEqual(['1', 'new.png', '2']);
});
test('続けて貼った画像は、貼った順に並ぶ', async () => {
  upload.mockResolvedValueOnce({ file: '1.png' }).mockResolvedValueOnce({ file: '2.png' });
  await show(); act(() => boxes()[0]!.focus());
  await paste([file(), file()]); await advance(800);
  expect(last().filter(b => b.kind === 'image').map(b => b.file)).toEqual(['1.png', '2.png']);
});
test('再生できない動画では画像の時刻を空にする', async () => {
  player.time = null; await show(); await pasteAt(0); await advance(800);
  expect(last()[1]).toMatchObject({ timeSec: null });
});
test('使えない画像は、理由を示して入れない', async () => {
  await show();
  await paste([file('image/bmp')]); expect(screen.getByRole('alert')).toHaveTextContent('PNG、JPEG、WebP、GIFの画像を選んでください');
  await paste([file('image/png', 10 * 1024 * 1024 + 1)]); expect(screen.getByRole('alert')).toHaveTextContent('10MBまで');
  vi.mocked(picture.ratio).mockRejectedValueOnce(new Error());
  await paste([file()]); expect(screen.getByRole('alert')).toHaveTextContent('画像を読み込めませんでした');
  expect(upload).not.toHaveBeenCalled();
  await paste([file()]); expect(screen.queryByRole('alert')).toBeNull();
});
test('文字も一緒に写し取ったときは、入力欄では文字を優先する', async () => {
  await show();
  await paste([file()], { target: boxes()[0]!, text: '表の文字' }); expect(upload).not.toHaveBeenCalled();
  await paste([file()], { text: '表の文字' }); expect(upload).toHaveBeenCalledTimes(1);
});
test('確認の窓を開いている間は貼らない', async () => {
  await show();
  const dialog = document.body.appendChild(document.createElement('dialog')); dialog.setAttribute('open', '');
  await paste([file()]); dialog.remove();
  expect(upload).not.toHaveBeenCalled();
});
test('ファイルを置いても入り、ブラウザがそのファイルを開かない', async () => {
  await show();
  const over = new Event('dragover', { bubbles: true, cancelable: true }); Object.assign(over, { dataTransfer: { types: ['Files'] } });
  document.body.dispatchEvent(over); expect(over.defaultPrevented).toBe(true);
  const drop = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(drop, { dataTransfer: { types: ['Files'], files: [file()] } });
  await act(async () => { document.body.dispatchEvent(drop); });
  expect(drop.defaultPrevented).toBe(true); expect(upload).toHaveBeenCalled();
});
test('時刻を押すとその場面へ移り、説明を直せる', async () => {
  given([text('a', ''), pic('b'), text('c', '')]); await show(true);
  await click('01:30'); expect(goTo).toHaveBeenCalledWith(90);
  fireEvent.change(screen.getByLabelText('画像の説明'), { target: { value: '左右対称' } }); await advance(800);
  expect(last()[1]).toMatchObject({ caption: '左右対称', timeSec: 90 });
});
test('画像の削除は、直後に元に戻せる', async () => {
  given([text('a', '1'), pic('b'), text('c', '2')]); await show(true);
  await click('画像を削除'); await advance(800);
  expect(last().map(b => b.id)).toEqual(['a', 'c']);
  await click('元に戻す'); await advance(800);
  expect(last().map(b => b.id)).toEqual(['a', 'b', 'c']);
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull();
});
test('画像に書き込むと、再生を止め、線を保存する', async () => {
  given([text('a', '1'), pic('b')]); await show(true);
  await click('書き込む'); expect(onInk).toHaveBeenCalled();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
  const canvas = document.querySelector('.canvas')!;
  fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
  fireEvent.pointerUp(canvas, { pointerId: 1 });
  await click('完了'); await advance(800);
  expect(last()[1]).toMatchObject({ ink: [{ tool: 'pen', points: [[100, 100]] }] });
  expect(document.querySelectorAll('.pic .ink path')).toHaveLength(1);
  expect(screen.getByRole('button', { name: '書き込みを直す' })).toBeVisible();
});
test('全部消しても、書く場所は残る', async () => {
  given([text('a', '1'), pic('b')]); await show(true);
  await click('文章を削除'); await click('画像を削除');
  expect(boxes()).toHaveLength(1);
});
test('保存に失敗しても入力は残り、再試行できる', async () => {
  await show(); put.mockRejectedValueOnce(new Error()); type('学び'); await advance(800);
  expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
  expect(boxes()[0]).toHaveValue('学び');
  await click('もう一度保存する');
  expect(screen.getByText('保存しました')).toBeVisible();
});
test('別のタブで更新されていたら、上書きせずに知らせ、最新を読み込める', async () => {
  await show(); rev = 5; type('自分の分'); await advance(800);
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('別のタブでこのノートが更新されました');
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: '自分の内容をコピー' })); });
  expect(writeText).toHaveBeenCalledWith('自分の分');
  given([text('z', '相手の分')], 5);
  await click('最新を読み込む');
  expect(boxes()[0]).toHaveValue('相手の分');
  type('続き'); await advance(800);
  expect(put.mock.lastCall.slice(0, 2)).toEqual([1, 5]);
});
test('読み込めないときは、書かせずにやり直せる', async () => {
  get.mockRejectedValueOnce(new Error('アプリに接続できません')); await show();
  expect(screen.getByRole('alert')).toHaveTextContent('アプリに接続できません');
  expect(screen.queryByLabelText('ノートの文章')).toBeNull();
  await click('もう一度読み込む'); expect(boxes()).toHaveLength(1);
});
test('離れる前に、書きかけと送信中の画像を保存し終える', async () => {
  await show(); let done!: (v: { file: string }) => void;
  upload.mockReturnValueOnce(new Promise(r => { done = r; }));
  type('A'); await paste([file()]);
  let ok: boolean | undefined; const wait = leaving.current!().then(x => { ok = x; });
  await advance(0); expect(ok).toBeUndefined();
  await act(async () => { done({ file: 'late.png' }); await wait; });
  expect(ok).toBe(true); expect(last().map(b => b.kind)).toEqual(['text', 'image', 'text']);
  put.mockRejectedValueOnce(new Error()); type('B');
  await act(async () => { ok = await leaving.current!(); });
  expect(ok).toBe(false);
});
test('一覧の「ノートあり」が変わるときだけ、一覧を読み直す', async () => {
  await show(); type('A'); await advance(800); expect(onChanged).toHaveBeenCalledTimes(1);
  ui.rerender(<NoteEditor videoId={1} hasNote leaving={leaving} getTime={() => 0} goTo={goTo} onChanged={onChanged} onShow={onShow} onInk={onInk} />);
  type('AB'); await advance(800); expect(onChanged).toHaveBeenCalledTimes(1);
});
test('別の画面で直した内容は、書きかけでなければ出す', async () => {
  given([text('a', '前')]); await show(true);
  given([text('a', '整理ページで直した文')], 4); announceToAll(); await heard();
  expect(boxes()[0]).toHaveValue('整理ページで直した文');
  type('続き'); await advance(800); expect(put.mock.lastCall.slice(0, 2)).toEqual([1, 4]);
});
test('書きかけの間は、別の画面の内容で置き換えない', async () => {
  given([text('a', '前')]); await show(true); type('書きかけ');
  given([text('a', '相手')], 4); announceToAll(); await heard();
  expect(boxes()[0]).toHaveValue('書きかけ');
});
test('自分で保存した後に、別の画面の知らせが届いても、作り直さない', async () => {
  given([text('a', '前'), pic('b')]); await show(true); await click('画像を削除'); await advance(800);
  given(last(), rev); announceToAll(); await heard();
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeVisible();
});
test('控えから戻して、開いたときと同じ版の番号になっても、戻した内容を出す', async () => {
  await show(); type('戻す前'); await advance(800);
  given([text('z', '')], 0); announceToAll(); await heard();
  expect(boxes()[0]).toHaveValue('');
});
test('窓を開いている間に変わった内容は、窓を閉じてから出す', async () => {
  given([text('a', '前')]); await show(true);
  const dialog = document.body.appendChild(document.createElement('dialog')); dialog.setAttribute('open', '');
  given([text('a', '戻した内容')], 4); announceToAll(); await heard(); await advance(3000);
  expect(boxes()[0]).toHaveValue('前');
  dialog.remove(); await advance(1000);
  expect(boxes()[0]).toHaveValue('戻した内容');
});
test('別の画面の内容を読んでいる間に書き始めても、書いたものを消さない', async () => {
  given([text('a', '前')]); await show(true);
  let answer!: (n: unknown) => void;
  get.mockReturnValueOnce(new Promise(ok => { answer = ok; }));
  announceToAll(); await heard();
  type('書き始めた');
  await act(async () => answer({ videoId: 1, rev: 4, blocks: [text('a', '相手')], updatedAt: '' }));
  expect(boxes()[0]).toHaveValue('書き始めた');
});
describe('下書き', () => {
  const draft = () => localStorage.getItem('note-draft-1');
  const showDraft = () => act(async () => { ui = render(<NoteEditor videoId={1} hasNote keepDraft leaving={leaving} getTime={() => 0} goTo={goTo} onChanged={onChanged} onShow={onShow} onInk={onInk} />); });
  /** 保存が終わる前に画面ごと消えたことにする */
  const closeAtOnce = () => { const left = draft(); put.mockImplementation(() => new Promise(() => {})); ui.unmount(); localStorage.setItem('note-draft-1', left!); working(); };
  const working = () => put.mockImplementation(async (videoId: number, base: number, blocks: NoteBlock[]) => {
    if (base !== rev) throw new ApiError('conflict', '');
    return { videoId, rev: ++rev, blocks, updatedAt: '' };
  });
  beforeEach(() => { localStorage.clear(); given([text('a', '前')]); });

  test('書いてすぐ閉じても、次に開くと残っていて、保存される', async () => {
    await showDraft(); type('最後の一行'); closeAtOnce();
    await showDraft(); expect(boxes()[0]).toHaveValue('最後の一行');
    await advance(800); expect(last()[0]).toMatchObject({ text: '最後の一行' });
    expect(draft()).toBeNull();
  });
  test('保存できたら残さず、開いただけでも作らない', async () => {
    await showDraft(); expect(draft()).toBeNull();
    type('A'); expect(draft()).toContain('A');
    await advance(800); expect(draft()).toBeNull();
  });
  test('閉じる間際の保存が間に合っていたら、知らせずに片付ける', async () => {
    await showDraft(); type('間に合った'); closeAtOnce();
    given([text('a', '間に合った')], 4); await showDraft(); await advance(800);
    expect(screen.queryByRole('alert')).toBeNull(); expect(draft()).toBeNull(); expect(put.mock.calls).toHaveLength(1);
  });
  test('下書きより新しい保存があれば、上書きせず知らせ、最新を選べる', async () => {
    await showDraft(); type('自分の分'); closeAtOnce();
    given([text('a', '相手の分')], 4); await showDraft(); await advance(800);
    expect(screen.getByRole('alert')).toHaveTextContent('更新されました'); expect(boxes()[0]).toHaveValue('自分の分');
    await click('最新を読み込む'); expect(boxes()[0]).toHaveValue('相手の分'); expect(draft()).toBeNull();
  });
  test('保存に失敗している間は残す', async () => {
    await showDraft(); put.mockRejectedValue(new Error()); type('A'); await advance(800);
    expect(draft()).toContain('A');
  });
  test('下書きで使っている画像が分かる。壊れた下書きは飛ばす', async () => {
    await showDraft(); put.mockRejectedValue(new Error()); await pasteAt(0);
    localStorage.setItem('note-draft-2', '{'); localStorage.setItem('note-draft-3', '{"rev":1,"blocks":[null]}'); localStorage.setItem('memo-draft-1', 'x');
    expect(draftImages()).toEqual(new Set(['new.png']));
  });
  test('壊れた下書きは使わない', async () => {
    localStorage.setItem('note-draft-1', '{'); await showDraft();
    expect(boxes()[0]).toHaveValue('前');
  });
  test('頼まれなければ、下書きを作らない', async () => { await show(true); type('A'); expect(draft()).toBeNull(); });
});
