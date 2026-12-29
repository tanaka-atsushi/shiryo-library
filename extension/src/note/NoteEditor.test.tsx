// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { NoteDoc } from '../shared/noteDoc.ts';
import { ApiError, api } from '../api.ts';
import { announceToAll } from '../store/changes.ts';
import { mixedDoc, pictureNode, textDoc as text } from '../testing.ts';
import { draftImages } from './draft.ts';
import { cursorAt, editor, field, type, written } from './fieldTesting.ts';
import { NoteEditor } from './NoteEditor.tsx';
import { picture } from './picture.ts';

const realTimeout = globalThis.setTimeout;
const openLink = vi.fn(), openPicture = vi.fn(), onChanged = vi.fn();
const leaving = { current: null as null | (() => Promise<boolean>) };
let ui: ReturnType<typeof render>, put: any, get: any, upload: any, rev = 0;
const file = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000.png`;
const NEW = file(9), pic = (n = 1) => pictureNode(file(n));
const given = (doc: NoteDoc, r = 3) => { rev = r; get.mockResolvedValue({ videoId: 1, rev: r, doc, updatedAt: '' }); };
const note = (over = {}) => <NoteEditor videoId={1} hasNote leaving={leaving} openLink={openLink} onChanged={onChanged} {...over} />;
const show = async (hasNote = false, over = {}) => { await act(async () => { ui = render(note({ hasNote, ...over })); }); };
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** 別の画面の知らせは、時計を止めていても本物の時間で届く */
const heard = async () => { await act(async () => { await new Promise(ok => realTimeout(ok, 50)); }); await advance(200); };
const upFile = (kind = 'image/png', size = 10) => { const f = new File(['x'], 'a.png', { type: kind }); Object.defineProperty(f, 'size', { value: size }); return f; };
const paste = (files: File[], over: { target?: Element; text?: string } = {}) => act(async () => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { files, getData: () => over.text ?? '' } });
  (over.target ?? document.body).dispatchEvent(e);
});
/** 保存した内容を、文字と画像の並びで見る */
const last = () => (put.mock.lastCall[2] as NoteDoc).content.map(n => n.type === 'picture' ? n.attrs!.file : (n.content ?? []).map(x => x.text).join(''));
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

beforeEach(() => {
  vi.useFakeTimers(); [openLink, openPicture, onChanged].forEach(f => f.mockClear());
  get = vi.spyOn(api, 'note'); given(text(''), 0);
  put = vi.spyOn(api, 'saveNote').mockImplementation(async (videoId, base, doc) => {
    if (base !== rev) throw new ApiError('conflict', '');
    return { videoId, rev: ++rev, doc, updatedAt: '' };
  });
  upload = vi.spyOn(api, 'uploadImage').mockResolvedValue({ file: NEW });
  vi.spyOn(picture, 'ratio').mockResolvedValue(0.5);
});
afterEach(() => { ui.unmount(); vi.useRealTimers(); vi.restoreAllMocks(); });

test('書いた文章を、続きの版として保存する', async () => {
  await show(); type('A'); await advance(800); type('AB'); await advance(800);
  expect(put.mock.calls.map((c: any[]) => [c[0], c[1], c[2]])).toEqual([[1, 0, text('A')], [1, 1, text('AB')]]);
  expect(screen.getByText('保存しました')).toBeVisible();
});
test('開いただけでは保存しない', async () => {
  given(mixedDoc('1', pic(), '')); await show(true); cursorAt(1); await advance(800);
  expect(put).not.toHaveBeenCalled();
});
test('貼った画像はカーソルの所に入り、続きを書ける', async () => {
  given(text('12')); await show(true); cursorAt(2); await paste([upFile()]);
  act(() => { editor().commands.insertContent('続き'); }); await advance(800);
  expect(last()).toEqual(['1', NEW, '続き2']);
  expect(put.mock.lastCall[2].content[1]).toEqual(pictureNode(NEW));
});
test('まだ書き始めていなければ、貼った画像は最後に入り、空の行を増やさない', async () => {
  given(text('1\n2')); await show(true); await paste([upFile()]); await advance(800);
  expect(last()).toEqual(['1', '2', NEW, '']);
  given(mixedDoc('1', '')); ui.unmount(); await show(true); await paste([upFile()]); await advance(800);
  expect(last()).toEqual(['1', NEW, '']);
});
test('続けて貼った画像は、貼った順に並ぶ', async () => {
  upload.mockResolvedValueOnce({ file: file(1) }).mockResolvedValueOnce({ file: file(2) });
  await show(); cursorAt(1); await paste([upFile(), upFile()]); await advance(800);
  expect(last().filter(Boolean)).toEqual([file(1), file(2)]);
});
test('画像を選んだまま別の画像を貼っても、選んでいた画像は消えない', async () => {
  given(mixedDoc(pic(), '')); await show(true); cursorAt(1); act(() => { editor().commands.setNodeSelection(0); });
  await paste([upFile()]); await advance(800);
  expect(last()).toEqual([file(1), NEW, '']);
});
test('使えない画像は、理由を示して入れない', async () => {
  await show();
  await paste([upFile('image/bmp')]); expect(screen.getByRole('alert')).toHaveTextContent('PNG、JPEG、WebP、GIFの画像を選んでください');
  await paste([upFile('image/png', 10 * 1024 * 1024 + 1)]); expect(screen.getByRole('alert')).toHaveTextContent('10MBまで');
  vi.mocked(picture.ratio).mockRejectedValueOnce(new Error());
  await paste([upFile()]); expect(screen.getByRole('alert')).toHaveTextContent('画像を読み込めませんでした');
  expect(upload).not.toHaveBeenCalled();
  await paste([upFile()]); expect(screen.queryByRole('alert')).toBeNull();
});
test('文字も一緒に写し取ったときは、書く所では文字を優先する', async () => {
  await show();
  await paste([upFile()], { target: field(), text: '表の文字' }); expect(upload).not.toHaveBeenCalled(); expect(written()).toBe('表の文字');
  await paste([upFile()], { text: '表の文字' }); expect(upload).toHaveBeenCalledTimes(1);
});
test('確認の窓を開いている間は貼らない', async () => {
  await show();
  const dialog = document.body.appendChild(document.createElement('dialog')); dialog.setAttribute('open', '');
  await paste([upFile()]); dialog.remove();
  expect(upload).not.toHaveBeenCalled();
});
test('ファイルを置いても入り、ブラウザがそのファイルを開かない', async () => {
  await show();
  const over = new Event('dragover', { bubbles: true, cancelable: true }); Object.assign(over, { dataTransfer: { types: ['Files'] } });
  document.body.dispatchEvent(over); expect(over.defaultPrevented).toBe(true);
  const drop = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(drop, { dataTransfer: { types: ['Files'], files: [upFile()] } });
  await act(async () => { document.body.dispatchEvent(drop); });
  expect(drop.defaultPrevented).toBe(true); expect(upload).toHaveBeenCalled();
});
describe('文字の大きさ', () => {
  const bigger = '文字を大きく', smaller = '文字を小さく';
  /** 文字と、その大きさの並び */
  const sizes = () => (editor().getJSON() as NoteDoc).content.flatMap(n => (n.content ?? []).map(x => [x.text, x.marks?.find(m => m.type === 'look')?.attrs!.size ?? null]));
  const select = (from: number, to: number) => act(() => { field().focus(); editor().commands.setTextSelection({ from, to }); });
  test('1回押すごとに、選んだ文字が0.1倍ずつ変わる。標準に戻ると跡が残らない', async () => {
    given(text('前中後')); await show(true); select(2, 3);
    const seen: unknown[] = [];
    for (const b of [bigger, bigger, smaller, smaller]) { await click(b); seen.push(sizes().find(x => x[0] === '中')?.[1]); }
    expect(seen).toEqual(['1.1', '1.2', '1.1', undefined]); expect(sizes()).toEqual([['前中後', null]]);
    await click(smaller); expect(sizes()).toEqual([['前', null], ['中', '0.9'], ['後', null]]);
    expect(editor().getHTML()).toContain('font-size: 0.9em');
  });
  test('0.6倍から3倍までで止まる', async () => {
    given(text('字')); await show(true); select(1, 2);
    for (let i = 0; i < 6; i++) await click(smaller);
    expect(sizes()).toEqual([['字', '0.6']]); expect(screen.getByRole('button', { name: smaller })).toHaveAttribute('aria-disabled', 'true');
    for (let i = 0; i < 26; i++) await click(bigger);
    expect(sizes()).toEqual([['字', '3.0']]); expect(screen.getByRole('button', { name: bigger })).toHaveAttribute('aria-disabled', 'true');
  });
  test.each([['small', '0.9', '0.7'], ['large', '1.4', '1.3'], ['huge', '2.0', '1.8']])('前に付けた大きさ「%s」も、近い段へ移る', async (old, up, down) => {
    given(text('字')); await show(true); select(1, 2);
    for (const [b, want] of [[bigger, up], [smaller, down]] as const) {
      act(() => { editor().commands.setMark('look', { size: old }); }); await click(b); expect(sizes()).toEqual([['字', want]]);
    }
  });
  test('大きさの違う文字をまとめて選んでも、差を保って変わる。色は残り、一度で元に戻せる', async () => {
    given(text('前中後')); await show(true); select(2, 3);
    act(() => { editor().commands.setMark('look', { size: '1.5', color: '#cc0000' }); });
    await advance(1000); select(1, 4); await click(bigger);
    expect(sizes()).toEqual([['前', '1.1'], ['中', '1.6'], ['後', '1.1']]);
    expect(editor().getHTML()).toContain('data-color="#cc0000"');
    await click('元に戻す'); expect(sizes()).toEqual([['前', null], ['中', '1.5'], ['後', null]]);
  });
  test('何も選んでいなければ、これから打つ文字に効く', async () => {
    given(text('前')); await show(true); cursorAt(2); await click(bigger); await click(bigger);
    act(() => { editor().view.dispatch(editor().state.tr.insertText('大')); });
    expect(sizes()).toEqual([['前', null], ['大', '1.2']]);
  });
});
test('文字の中に画像を置いても、1回だけ入る', async () => {
  given(text('12')); await show(true);
  const drop = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(drop, { dataTransfer: { types: ['Files'], files: [upFile()], getData: () => '' } });
  await act(async () => { field().dispatchEvent(drop); });
  expect(upload).toHaveBeenCalledTimes(1);
});
test('画像を押すと大きく開き、書き込んだ線を保存する', async () => {
  given(mixedDoc('1', pic(), '')); await show(true);
  fireEvent.click(document.querySelector('.pic')!); await advance(500);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 50 } as DOMRect);
  const canvas = document.querySelector('.canvas')!;
  fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
  fireEvent.pointerUp(canvas, { pointerId: 1 });
  await click('完了'); await advance(800);
  expect(put.mock.lastCall[2].content[1].attrs.ink).toMatchObject([{ tool: 'marker', points: [[100, 100]] }]);
  expect(document.querySelectorAll('.pic .ink path')).toHaveLength(1);
});
test('大きい画面から消した画像は、元に戻せる', async () => {
  given(mixedDoc('1', pic(), '2')); await show(true);
  fireEvent.click(document.querySelector('.pic')!); await click('画像を削除'); await advance(800);
  expect(last()).toEqual(['1', '2']);
  await click('元に戻す'); await advance(800); expect(last()).toEqual(['1', file(1), '2']);
});
test('別の窓で開くときは、書きかけを保存し終えてから、何枚目かを伝える', async () => {
  given(mixedDoc(pic(), pic(2), pic(), '')); await show(true, { openPicture });
  act(() => { editor().commands.insertContentAt(editor().state.doc.content.size - 1, '書きかけ'); });
  await act(async () => { fireEvent.click(document.querySelectorAll('.pic')[2]!); });
  expect(put).toHaveBeenCalledTimes(1); expect(openPicture).toHaveBeenCalledExactlyOnceWith(1, file(1), 1);
  expect(document.querySelector('.viewer')).toBeNull();
  openPicture.mockClear(); put.mockRejectedValue(new Error()); type('保存できない');
  await act(async () => { editor().commands.insertContent(pic()); });
  await act(async () => { fireEvent.click(document.querySelector('.pic')!); });
  expect(openPicture).not.toHaveBeenCalled(); expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
});
test('リンクは、書きかけを保存し終えてから開く', async () => {
  const link = { type: 'paragraph', content: [{ type: 'text', text: '先', marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] }] };
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
  given(mixedDoc(link)); await show(true); act(() => { editor().commands.insertContentAt(2, '書きかけ'); }); cursorAt(1);
  await click('https://example.com/');
  expect(put).toHaveBeenCalledTimes(1); expect(openLink).toHaveBeenCalledExactlyOnceWith('https://example.com/');
});
test('ほかのページから貼った、このノートのものではない画像は入れない', async () => {
  await show();
  act(() => { editor().commands.setContent('<p>文</p><div data-picture="" data-file="&quot;../x.png&quot;" data-ratio="1" data-ink="[]"></div>'); }); await advance(800);
  expect(last()).toEqual(['文']);
});
test('保存に失敗しても入力は残り、再試行できる', async () => {
  await show(); put.mockRejectedValueOnce(new Error()); type('学び'); await advance(800);
  expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした');
  expect(written()).toBe('学び');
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
  given(text('相手の分'), 5);
  await click('最新を読み込む');
  expect(written()).toBe('相手の分');
  type('続き'); await advance(800);
  expect(put.mock.lastCall.slice(0, 2)).toEqual([1, 5]);
});
test('読み込めないときは、書かせずにやり直せる', async () => {
  get.mockRejectedValueOnce(new Error('読めませんでした')); await show();
  expect(screen.getByRole('alert')).toHaveTextContent('読めませんでした');
  expect(screen.queryByLabelText('ノートの文章')).toBeNull();
  await click('もう一度読み込む'); expect(field()).toBeVisible();
});
test('離れる前に、書きかけと送信中の画像を保存し終える', async () => {
  await show(); let done!: (v: { file: string }) => void;
  upload.mockReturnValueOnce(new Promise(r => { done = r; }));
  type('A'); await paste([upFile()]);
  let ok: boolean | undefined; const wait = leaving.current!().then(x => { ok = x; });
  await advance(0); expect(ok).toBeUndefined();
  await act(async () => { done({ file: NEW }); await wait; });
  expect(ok).toBe(true); expect(last()).toEqual(['A', NEW, '']);
  put.mockRejectedValueOnce(new Error()); type('B');
  await act(async () => { ok = await leaving.current!(); });
  expect(ok).toBe(false);
});
test('一覧の「ノートあり」が変わるときだけ、一覧を読み直す', async () => {
  await show(); type('A'); await advance(800); expect(onChanged).toHaveBeenCalledTimes(1);
  ui.rerender(note());
  type('AB'); await advance(800); expect(onChanged).toHaveBeenCalledTimes(1);
});
test('別の画面で直した内容は、書きかけでなければ出す', async () => {
  given(text('前')); await show(true);
  given(text('整理ページで直した文'), 4); announceToAll(); await heard();
  expect(written()).toBe('整理ページで直した文');
  type('続き'); await advance(800); expect(put.mock.lastCall.slice(0, 2)).toEqual([1, 4]);
});
test('書きかけの間は、別の画面の内容で置き換えない', async () => {
  given(text('前')); await show(true); type('書きかけ');
  given(text('相手'), 4); announceToAll(); await heard();
  expect(written()).toBe('書きかけ');
});
test('自分で保存した後に、別の画面の知らせが届いても、作り直さない', async () => {
  given(text('前')); await show(true); type('後'); await advance(800); const mine = field();
  given(put.mock.lastCall[2], rev); announceToAll(); await heard();
  expect(field()).toBe(mine);
});
test('別の窓で書き込んで作り直しても、カーソルは元の所に残る', async () => {
  given(mixedDoc('12', pic(), '')); await show(true); cursorAt(2);
  given(mixedDoc('12', pictureNode(file(1), [{ tool: 'pen', color: '#e0263c', width: 6, points: [[1, 2]] }]), ''), 4); announceToAll(); await heard();
  expect(document.querySelectorAll('.pic .ink path')).toHaveLength(1); expect(field()).toHaveFocus();
  act(() => { editor().commands.insertContent('続き'); }); expect(written()).toMatch(/^1続き2/);
  given(text(''), 9); announceToAll(); await heard(); await advance(800);
});
test('控えから戻して、開いたときと同じ版の番号になっても、戻した内容を出す', async () => {
  await show(); type('戻す前'); await advance(800);
  given(text(''), 0); announceToAll(); await heard();
  expect(written()).toBe('');
});
test('窓を開いている間に変わった内容は、窓を閉じてから出す', async () => {
  given(text('前')); await show(true);
  const dialog = document.body.appendChild(document.createElement('dialog')); dialog.setAttribute('open', '');
  given(text('戻した内容'), 4); announceToAll(); await heard(); await advance(3000);
  expect(written()).toBe('前');
  dialog.remove(); await advance(1000);
  expect(written()).toBe('戻した内容');
});
test('別の画面の内容を読んでいる間に書き始めても、書いたものを消さない', async () => {
  given(text('前')); await show(true);
  let answer!: (n: unknown) => void;
  get.mockReturnValueOnce(new Promise(ok => { answer = ok; }));
  announceToAll(); await heard();
  type('書き始めた');
  await act(async () => answer({ videoId: 1, rev: 4, doc: text('相手'), updatedAt: '' }));
  expect(written()).toBe('書き始めた');
});
describe('下書き', () => {
  const draft = () => localStorage.getItem('note-draft-1');
  const showDraft = () => act(async () => { ui = render(note({ keepDraft: true })); });
  /** 保存が終わる前に画面ごと消えたことにする */
  const closeAtOnce = () => { const left = draft(); put.mockImplementation(() => new Promise(() => {})); ui.unmount(); localStorage.setItem('note-draft-1', left!); working(); };
  const working = () => put.mockImplementation(async (videoId: number, base: number, doc: NoteDoc) => {
    if (base !== rev) throw new ApiError('conflict', '');
    return { videoId, rev: ++rev, doc, updatedAt: '' };
  });
  beforeEach(() => { localStorage.clear(); given(text('前')); });

  test('書いてすぐ閉じても、次に開くと残っていて、保存される', async () => {
    await showDraft(); type('最後の一行'); closeAtOnce();
    await showDraft(); expect(written()).toBe('最後の一行');
    await advance(800); expect(last()).toEqual(['最後の一行']);
    expect(draft()).toBeNull();
  });
  test('保存できたら残さず、開いただけでも作らない', async () => {
    await showDraft(); expect(draft()).toBeNull();
    type('A'); expect(draft()).toContain('A');
    await advance(800); expect(draft()).toBeNull();
  });
  test('閉じる間際の保存が間に合っていたら、知らせずに片付ける', async () => {
    await showDraft(); type('間に合った'); closeAtOnce();
    given(text('間に合った'), 4); await showDraft(); await advance(800);
    expect(screen.queryByRole('alert')).toBeNull(); expect(draft()).toBeNull(); expect(put.mock.calls).toHaveLength(1);
  });
  test('下書きより新しい保存があれば、上書きせず知らせ、最新を選べる', async () => {
    await showDraft(); type('自分の分'); closeAtOnce();
    given(text('相手の分'), 4); await showDraft(); await advance(800);
    expect(screen.getByRole('alert')).toHaveTextContent('更新されました'); expect(written()).toBe('自分の分');
    await click('最新を読み込む'); expect(written()).toBe('相手の分'); expect(draft()).toBeNull();
  });
  test('保存に失敗している間は残す', async () => {
    await showDraft(); put.mockRejectedValue(new Error()); type('A'); await advance(800);
    expect(draft()).toContain('A');
  });
  test('下書きで使っている画像が分かる。壊れた下書きは飛ばす', async () => {
    await showDraft(); put.mockRejectedValue(new Error()); await paste([upFile()]);
    localStorage.setItem('note-draft-2', '{'); localStorage.setItem('note-draft-3', '{"rev":1,"doc":{"type":"doc","content":[null]}}'); localStorage.setItem('memo-draft-1', 'x');
    expect(draftImages()).toEqual(new Set([NEW]));
  });
  test('書式のない頃の下書きも、引き継いで保存する', async () => {
    localStorage.setItem('note-draft-1', JSON.stringify({ rev: 3, blocks: [{ id: 'a', kind: 'text', text: '前の版で書いた文' }, { id: 'b', kind: 'image', file: file(1), ratio: 0.5, timeSec: 5, caption: '図', ink: [] }] }));
    expect(draftImages()).toEqual(new Set([file(1)]));
    await showDraft(); await advance(800); expect(last()).toEqual(['前の版で書いた文', file(1), '図']); expect(draft()).toBeNull();
  });
  test('壊れた下書きは使わない', async () => {
    localStorage.setItem('note-draft-1', '{'); await showDraft();
    expect(written()).toBe('前');
  });
  test('頼まれなければ、下書きを作らない', async () => { await show(true); type('A'); expect(draft()).toBeNull(); });
});
