// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type, written } from './note/fieldTesting.ts';
import { textDoc } from './testing.ts';
import type { ImportResult, Note, Theme, Video } from './shared/types.ts';
import { ApiError, api, type Api } from './api.ts';
import { App } from './App.tsx';
import { sampleVideo } from './sample.ts';
import * as account from './youtube/account.ts';
import { announceToAll } from './store/changes.ts';

const READS: (keyof Api)[] = ['status', 'videos', 'order', 'themes', 'memos', 'note', 'prepareSearch', 'search', 'image'];
let videos: Video[], themes: Theme[], loggedIn: boolean, sent: unknown[][];
const user = userEvent.setup(), openVideo = vi.fn(), onLogin = vi.fn();
const result = (over: Partial<ImportResult> = {}): ImportResult =>
  ({ added: 3, existing: 1, unavailable: 1, videoIds: [1], stopped: null, ...over });
const note = (videoId: number): Note => ({ videoId, rev: 0, doc: textDoc(''), updatedAt: '' });

const named = (id: number, title: string): Video => ({ ...sampleVideo, id, meta: { ...sampleVideo.meta!, title } });
beforeEach(() => {
  sessionStorage.clear(); openVideo.mockReset();
  themes = [{ id: 7, name: '研究', parentId: null, position: 0, videoCount: 1 }];
  videos = [{ ...sampleVideo, themeIds: [7], tags: ['重要'] }, { ...named(2, '二本目'), status: 'watched' }];
  loggedIn = true; sent = []; onLogin.mockReset();
  const replies: Partial<Api> = {
    status: async () => ({ loggedIn }), themes: async () => themes, videos: async () => videos, memos: async () => [], search: async () => [],
    order: async theme => videos.filter(v => v.themeIds.includes(theme)).map(v => v.id),
    note: async id => note(id), saveNote: async (videoId, rev, doc) => ({ videoId, rev: rev + 1, doc, updatedAt: '' }),
    importUrl: async () => result(),
  };
  // 書き込みは、頼んだ順にsentへ残す
  for (const name of Object.keys(api) as (keyof Api)[]) {
    vi.spyOn(api, name).mockImplementation(async (...args: unknown[]) => {
      if (!READS.includes(name)) sent.push([name, ...args]);
      return (replies[name] as ((...a: unknown[]) => Promise<any>) | undefined)?.(...args);
    });
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const Settings = (p: { onClose: () => void }) => <button onClick={p.onClose}>設定を閉じる</button>;
const show = () => render(<App Settings={Settings} openVideo={openVideo} openLink={() => {}} onLogin={onLogin} />);
const open = async () => { show(); await screen.findByRole('button', { name: /二本目/ }); };
async function submit(url: string) {
  await user.click(screen.getByRole('button', { name: 'URLを追加' }));
  await user.type(screen.getByLabelText(/プレイリストのURL/), url);
  await user.click(screen.getByRole('button', { name: '追加' }));
}

test('結果の件数を示して閉じる', async () => {
  await open();
  await submit('https://youtu.be/x');
  expect(await screen.findByText('追加3件、登録済み1件、取得不可1件')).toHaveAttribute('role', 'status');
  expect(screen.queryByLabelText(/プレイリストのURL/)).toBeNull();
});
test('詳細から、まだ入れていないテーマに入れられる', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  await user.selectOptions(screen.getByLabelText('テーマに入れる'), '研究');
  expect(sent).toContainEqual(['bulk', [2], { addThemeId: 7 }]);
  expect(await screen.findByText('1本を「研究」に入れました')).toBeVisible();
});
test.each([['詳細', 'テーマに入れる', [2]], ['選択中の帯', '入れるテーマ', [1, 2]]])('%sのメニューから、新しいテーマを作って入れられる', async (_where, label, ids) => {
  vi.mocked(api.createTheme).mockImplementation(async (name, parentId) => { sent.push(['createTheme', name, parentId]); return { id: 9, name, parentId, position: 1, videoCount: 0 }; });
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  if (ids.length > 1) for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  await user.selectOptions(screen.getByLabelText(label), 'テーマを追加');
  await user.click(screen.getByRole('button', { name: 'キャンセル' })); expect(sent).toEqual([]);
  await user.selectOptions(screen.getByLabelText(label), 'テーマを追加');
  await user.type(screen.getByLabelText('テーマの名前'), '統計{Enter}');
  expect(await screen.findByText(`${ids.length}本を「統計」に入れました`)).toBeVisible();
  expect(sent).toEqual([['createTheme', '統計', null], ['bulk', ids, { addThemeId: 9 }]]);
});
test('開いているテーマを追加先にする', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await submit('u');
  expect(sent[0]).toEqual(['importUrl', 'u', 7, undefined]);
});
test('動画とプレイリストの両方なら選択肢を出す', async () => {
  await open();
  vi.mocked(api.importUrl).mockResolvedValueOnce({ needsChoice: true });
  await submit('both');
  expect(await screen.findByRole('button', { name: 'この動画だけ' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'プレイリスト全体' }));
  expect(sent.at(-1)).toEqual(['importUrl', 'both', null, 'playlist']);
});
test('ログインが切れていて追加できなければ、その場でログインでき、URLが残っている', async () => {
  await open();
  vi.mocked(api.importUrl).mockResolvedValue(result({ added: 0, videoIds: [], stopped: { reason: 'login' } }));
  await submit('u');
  vi.spyOn(account, 'login').mockResolvedValue();
  await user.click(await screen.findByRole('button', { name: 'Googleでログイン' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.getByLabelText(/プレイリストのURL/)).toHaveValue('u');
});
test('枠切れでは、取り込めた数と再開できる日本時間を示す', async () => {
  await open();
  vi.mocked(api.importUrl).mockResolvedValue(result({ added: 50, stopped: { reason: 'quota', resetAt: '2026-12-28T08:00:00.000Z' } }));
  await submit('u');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('本日の取得上限に達しました。12月28日 17:00以降にもう一度取り込んでください');
  expect(alert).toHaveTextContent('追加50件');
});
test('誤ったURLは理由を示し、入力を残す', async () => {
  await open();
  vi.mocked(api.importUrl).mockRejectedValue(new ApiError('invalid', '正しいURLを'));
  await submit('abc');
  expect(await screen.findByRole('alert')).toHaveTextContent('正しいURLを');
  expect(screen.getByLabelText(/プレイリストのURL/)).toHaveValue('abc');
});
test('ログインしていなくても一覧は使え、案内からログインできる', async () => {
  loggedIn = false;
  const login = vi.spyOn(account, 'login').mockRejectedValueOnce(new Error('ログインが終わっていません')).mockImplementation(async () => { loggedIn = true; });
  await open();
  await user.click(screen.getByRole('button', { name: 'Googleでログイン' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ログインが終わっていません');
  expect(onLogin).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Googleでログイン' }));
  await waitFor(() => expect(screen.queryByText(/Googleにログインすると/)).toBeNull());
  expect(login).toHaveBeenCalledTimes(2);
  expect(onLogin).toHaveBeenCalledOnce(); // 題名などをすぐ取り直す
  await user.click(screen.getByRole('button', { name: '設定' }));
  expect(screen.getByRole('button', { name: '設定を閉じる' })).toBeVisible();
});
test('テーマを開くと、動画をすべて読み直すのを待たずに、テーマの順番で並べる', async () => {
  videos = videos.map(v => ({ ...v, themeIds: [7] })); await open();
  vi.mocked(api.order).mockResolvedValue([2, 1]);
  vi.mocked(api.videos).mockReturnValue(new Promise(() => {}));
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await waitFor(() => expect(screen.getAllByRole('checkbox').map(x => x.getAttribute('aria-label'))).toEqual(['選択 二本目', '選択 統計学の基礎']));
});
test('別の画面での変更が、読み直しなしで出る', async () => {
  await open();
  videos = [...videos, named(3, 'パネルで足した動画')];
  announceToAll();
  expect(await screen.findByText('パネルで足した動画')).toBeInTheDocument();
});
test('視聴状況とタグで絞り込む', async () => {
  await open();
  await user.selectOptions(screen.getByLabelText('視聴状況で絞り込む'), '視聴済み');
  expect(screen.queryByRole('button', { name: /統計学の基礎/ })).toBeNull();
  await user.selectOptions(screen.getByLabelText('視聴状況で絞り込む'), 'すべての状況');
  await user.selectOptions(screen.getByLabelText('タグで絞り込む'), '重要');
  expect(screen.queryByRole('button', { name: /二本目/ })).toBeNull();
});
test('自動の並べ替えを選べ、自分の順番に戻せる', async () => {
  videos[0].createdAt = '2026-12-01T00:00:00Z'; videos[1].createdAt = '2026-12-02T00:00:00Z';
  await open();
  const names = () => screen.getAllByRole('checkbox').map(b => b.getAttribute('aria-label'));
  const before = names();
  await user.selectOptions(screen.getByLabelText('並べ替え'), '追加日の新しい順');
  expect(names()).toEqual([...before].reverse());
  expect(screen.getByText(/「自分の順番」にすると/)).toBeVisible();
  await user.selectOptions(screen.getByLabelText('並べ替え'), '自分の順番');
  expect(names()).toEqual(before);
  expect(sent).toEqual([]);
});
describe('並べ替えの記憶', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());
  test('選んだ並べ替えを、開き直しても使う', async () => {
    await open();
    await user.selectOptions(screen.getByLabelText('並べ替え'), '長い順');
    cleanup();
    await open();
    expect(screen.getByLabelText('並べ替え')).toHaveDisplayValue('長い順');
  });
  test.each(['なくなった並べ替え', 'toString'])('知らない値「%s」が残っていたら自分の順番にする', async value => {
    localStorage.setItem('sort', value);
    await open();
    expect(screen.getByLabelText('並べ替え')).toHaveDisplayValue('自分の順番');
  });
  test('ブラウザに保存できなくても並べ替えられる', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    await open();
    await user.selectOptions(screen.getByLabelText('並べ替え'), '題名順');
    expect(screen.getByLabelText('並べ替え')).toHaveDisplayValue('題名順');
  });
});
test('複数選択してタグとテーマを付ける', async () => {
  await open();
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  const bar = within(screen.getByRole('region', { name: '選択中の動画' }));
  expect(bar.getByText('2本を選択中')).toBeVisible();
  await user.type(bar.getByLabelText('付けるタグ'), '入門');
  await user.click(bar.getByRole('button', { name: 'タグを付ける' }));
  expect(sent[0]).toEqual(['bulk', [1, 2], { addTags: ['入門'] }]);
  await user.selectOptions(bar.getByLabelText('入れるテーマ'), '研究');
  expect(sent[1]).toEqual(['bulk', [1, 2], { addThemeId: 7 }]);
});
test('動画の削除は、消えるものを示して確認する', async () => {
  videos[1].memoCount = 3;
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  await user.click(screen.getByRole('button', { name: 'この動画を削除' }));
  expect(screen.getByText('この動画と、メモ3件、学びノートを削除します。元に戻せません。')).toBeVisible();
  expect(sent).toEqual([]);
  await user.click(screen.getByRole('button', { name: '削除する' }));
  expect(sent[0]).toEqual(['deleteVideo', 2]);
});
test('テーマの追加、改名、削除ができる', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: 'テーマを追加' }));
  await user.type(screen.getByLabelText('テーマの名前'), 'デザイン{Enter}');
  expect(sent[0]).toEqual(['createTheme', 'デザイン', null]);
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await user.click(screen.getByRole('button', { name: '名前を変える' }));
  await user.clear(screen.getByLabelText('テーマの名前'));
  await user.type(screen.getByLabelText('テーマの名前'), '調査{Enter}');
  expect(sent[1]).toEqual(['renameTheme', 7, '調査']);
  await user.click(screen.getByRole('button', { name: 'テーマを削除' }));
  expect(screen.getByText('テーマだけを削除します。中の動画は残ります。')).toBeVisible();
  await user.click(screen.getByRole('button', { name: '削除する' }));
  expect(sent[2]).toEqual(['deleteTheme', 7]);
});
test('タグを直せる', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
  await user.type(screen.getByLabelText('タグを追加'), '入門{Enter}');
  expect(sent[0]).toEqual(['setTags', 1, ['重要', '入門']]);
  await user.click(screen.getByRole('button', { name: 'タグ「重要」を外す' }));
  expect(sent[1]).toEqual(['setTags', 1, []]);
});
test('利用不可の動画は、URLで示して再確認できる', async () => {
  videos = [{ ...sampleVideo, meta: null, unavailable: true }, videos[1]];
  await open();
  await user.click(screen.getByRole('button', { name: /watch\?v=v0000000001/ }));
  await user.click(screen.getByRole('button', { name: '再確認' }));
  expect(sent[0]).toEqual(['refreshVideo', 1]);
});
test('保存を読めないときは知らせる', async () => {
  vi.mocked(api.videos).mockRejectedValue(new ApiError('internal', '処理できませんでした。もう一度試してください'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('処理できませんでした');
});

describe('学びノート', () => {
  const title = () => screen.getByRole('heading', { level: 2, name: /二本目|統計学の基礎/ });
  test('書いてすぐ別の動画へ移っても、保存してから移る', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: /二本目/ }));
    await screen.findByLabelText('ノートの文章'); type('学び');
    await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
    await vi.waitFor(() => expect(title()).toHaveTextContent('統計学の基礎'));
    expect(sent.find(s => s[0] === 'saveNote')).toMatchObject(['saveNote', 2, 0, textDoc('学び')]);
  });
  test('保存できなければ移らずに知らせ、入力を残す', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: /二本目/ }));
    await screen.findByLabelText('ノートの文章'); type('学び');
    vi.mocked(api.saveNote).mockRejectedValue(new ApiError('internal', 'x'));
    await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
    expect(await screen.findByText(/学びノートを保存できていないため/)).toBeVisible();
    expect(title()).toHaveTextContent('二本目');
    expect(written()).toBe('学び');
  });
});
test('開いているテーマをもう一度押しても、一覧が消えない', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await waitFor(() => expect(document.querySelectorAll('.item')).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  expect(document.querySelectorAll('.item')).toHaveLength(1);
});
const memo = { id: 1, videoId: 2, timeSec: null, body: '要点', createdAt: '', updatedAt: '' };
describe('同じタブで離れて戻ったとき', () => {
  const visit = async () => { cleanup(); show(); await screen.findByRole('button', { name: /^研究/ }); };
  test('見ていた一覧、絞り込み、選んだ動画に戻る', async () => {
    vi.mocked(api.memos).mockResolvedValue([memo]);
    await visit();
    await user.click(screen.getByRole('button', { name: /^研究/ }));
    await user.selectOptions(screen.getByLabelText('タグで絞り込む'), '重要');
    await user.click(document.querySelector<HTMLElement>('.item .open')!);
    await visit();
    expect(await screen.findByRole('heading', { name: '研究' })).toBeVisible();
    expect(await screen.findByRole('button', { name: '全体' })).toBeVisible(); // 選んだ動画のメモ
    expect(screen.getByLabelText('タグで絞り込む')).toHaveValue('重要');
  });
  test('その間にテーマが消えていたら、すべての動画を出す', async () => {
    sessionStorage.setItem('place', JSON.stringify({ view: 99, status: '', tag: '', selected: null }));
    await visit(); expect(await screen.findByRole('heading', { name: 'すべての動画' })).toBeVisible();
  });
  test('壊れた記録は使わない', async () => {
    sessionStorage.setItem('place', '{'); await visit();
    expect(screen.getByRole('heading', { name: 'すべての動画' })).toBeVisible();
  });
});

test('保存が終わる前に別のテーマへ移っても、移った先の一覧が出る', async () => {
  let saved!: () => void;
  vi.mocked(api.patchVideo).mockImplementation(() => new Promise(ok => { saved = () => ok(videos[1]!); }));
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  await user.selectOptions(await screen.findByLabelText('視聴状況'), 'watching');
  await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: /研究/ }));
  saved();
  await new Promise(ok => setTimeout(ok, 50));
  expect(await screen.findByRole('checkbox', { name: /統計学の基礎/ })).toBeVisible();
});
describe('検索', () => {
  beforeEach(() => {
    vi.mocked(api.search).mockImplementation(async q => q === '実例' ? [{ videoId: 2, hit: { kind: 'memo', text: '実例の話', timeSec: 125 } }]
      : q === '要点' ? [{ videoId: 2, hit: { kind: 'memo', text: '要点', timeSec: null } }] : []);
  });
  const find = async (q: string) => { await user.clear(screen.getByRole('searchbox')); await user.type(screen.getByRole('searchbox'), q); };

  test('一致した動画だけを出し、該当箇所を押すとその場面を開く', async () => {
    await open(); await find('実例');
    await waitFor(() => expect(screen.queryByRole('button', { name: /統計学の基礎/ })).toBeNull());
    await user.click(await screen.findByRole('button', { name: /02:05.*実例の話/ }));
    await waitFor(() => expect(openVideo).toHaveBeenCalledWith(videos[1]!.youtubeId, 125));
    cleanup(); await open(); // 戻ると、検索した一覧に帰る
    expect(screen.getByRole('searchbox')).toHaveValue('実例');
    expect(await screen.findByRole('button', { name: /実例の話/ })).toBeVisible();
  });
  test('時刻のないメモなら、YouTubeへは移らず、その動画の詳細を出す', async () => {
    vi.mocked(api.memos).mockResolvedValue([memo]);
    await open(); await find('要点');
    await user.click(await screen.findByRole('button', { name: /^メモ.*要点/ }));
    expect(await screen.findByRole('button', { name: '全体' })).toBeVisible();
    expect(openVideo).not.toHaveBeenCalled();
  });
  test('見つからなければ、そう出す', async () => {
    await open(); await find('ない語');
    expect(await screen.findByText(/「ない語」を含む動画はありません/)).toBeVisible();
  });
});
