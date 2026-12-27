// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportResult, Theme, Video } from '../../shared/types.ts';
import { api } from './api.ts';
import { App } from './App.tsx';
import { VideoDetail } from './player/VideoDetail.tsx';
import { sampleVideo } from './sample.ts';
import { announceToAll } from './store/changes.ts';

type Reply = { status?: number; body: unknown };
let videos: Video[], themes: Theme[], replies: Record<string, Reply | ((body: any) => Reply)>, sent: { key: string; body: any }[];
const user = userEvent.setup();
const result = (over: Partial<ImportResult> = {}): Reply =>
  ({ body: { added: 3, existing: 1, unavailable: 1, videoIds: [1], stopped: null, ...over } });

beforeEach(() => {
  themes = [{ id: 7, name: '研究', parentId: null, position: 0, videoCount: 1 }];
  videos = [{ ...sampleVideo, themeIds: [7], tags: ['重要'] }, { ...sampleVideo, id: 2, customName: '二本目', status: 'watched' }];
  sent = [];
  replies = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${url}`;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (init.method && init.method !== 'GET') sent.push({ key, body });
    const base: Record<string, Reply> = {
      'GET /api/status': { body: { hasKey: true } }, 'GET /api/themes': { body: themes },
      'GET /api/videos': { body: videos }, 'GET /api/videos/1/note': { body: { videoId: 1, rev: 0, blocks: [{ id: 'a', kind: 'text', text: '' }], updatedAt: '' } },
      'GET /api/videos/2/note': { body: { videoId: 2, rev: 0, blocks: [{ id: 'b', kind: 'text', text: '' }], updatedAt: '' } },
      'GET /api/videos/1/memos': { body: [] }, 'GET /api/videos/2/memos': { body: [] }, 'GET /api/videos?theme=7': { body: videos.filter(v => v.themeIds.includes(7)) },
    };
    const r = replies[key] ?? base[key] ?? { body: { ok: true } };
    const reply = typeof r === 'function' ? r(body) : r;
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => { render(<App Detail={VideoDetail} />); await screen.findByRole('button', { name: /二本目/ }); };
async function submit(url: string) {
  await user.click(screen.getByRole('button', { name: 'URLを追加' }));
  await user.type(screen.getByLabelText(/プレイリストのURL/), url);
  await user.click(screen.getByRole('button', { name: '追加' }));
}

test('結果の件数を示して閉じる', async () => {
  await open();
  replies['POST /api/import'] = result();
  await submit('https://youtu.be/x');
  expect(await screen.findByText('追加3件、登録済み1件、取得不可1件')).toHaveAttribute('role', 'status');
  expect(screen.queryByLabelText(/プレイリストのURL/)).toBeNull();
});
test('開いているテーマを追加先にする', async () => {
  await open();
  replies['POST /api/import'] = result();
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await submit('u');
  expect(sent[0].body).toEqual({ url: 'u', themeId: 7 });
});
test('動画とプレイリストの両方なら選択肢を出す', async () => {
  await open();
  replies['POST /api/import'] = b => b.choose ? result() : { status: 409, body: { needsChoice: true } };
  await submit('both');
  expect(await screen.findByRole('button', { name: 'この動画だけ' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'プレイリスト全体' }));
  expect(sent.at(-1)!.body).toEqual({ url: 'both', themeId: null, choose: 'playlist' });
});
test('枠切れでは、取り込めた数と再開できる日本時間を示す', async () => {
  await open();
  replies['POST /api/import'] = result({ added: 50, stopped: { reason: 'quota', resetAt: '2026-12-28T08:00:00.000Z' } });
  await submit('u');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('本日の取得上限に達しました。12月28日 17:00以降にもう一度取り込んでください');
  expect(alert).toHaveTextContent('追加50件');
});
test('誤ったURLは理由を示し、入力を残す', async () => {
  await open();
  replies['POST /api/import'] = { status: 400, body: { error: { code: 'invalid', message: '正しいURLを' } } };
  await submit('abc');
  expect(await screen.findByRole('alert')).toHaveTextContent('正しいURLを');
  expect(screen.getByLabelText(/プレイリストのURL/)).toHaveValue('abc');
});
test('キー未設定なら案内を出し、一覧は使える', async () => {
  replies['GET /api/status'] = { body: { hasKey: false } };
  await open();
  expect(screen.getByText(/APIキーが未設定/)).toBeVisible();
});
test('設定画面があれば、キー未設定の案内から開け、閉じると確かめ直す', async () => {
  replies['GET /api/status'] = { body: { hasKey: false } };
  render(<App Detail={VideoDetail} Settings={p => <button onClick={p.onClose}>設定を閉じる</button>} />);
  await user.click(await screen.findByRole('button', { name: 'APIキーを設定する' }));
  replies['GET /api/status'] = { body: { hasKey: true } };
  await user.click(screen.getByRole('button', { name: '設定を閉じる' }));
  await waitFor(() => expect(screen.queryByText(/APIキーが未設定/)).toBeNull());
  await user.click(screen.getByRole('button', { name: '設定' }));
  expect(screen.getByRole('button', { name: '設定を閉じる' })).toBeVisible();
});
test('テーマを開くと、動画をすべて読み直すのを待たずに、テーマの順番で並べる', async () => {
  videos = videos.map(v => ({ ...v, themeIds: [7] })); await open();
  replies['GET /api/videos?theme=7'] = { body: [...videos].reverse() };
  vi.spyOn(api, 'videos').mockReturnValue(new Promise(() => {}));
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await waitFor(() => expect(screen.getAllByRole('checkbox').map(x => x.getAttribute('aria-label'))).toEqual(['選択 二本目', '選択 統計学の基礎']));
  vi.mocked(api.videos).mockRestore();
});
test('別の画面での変更が、読み直しなしで出る', async () => {
  await open();
  videos = [...videos, { ...sampleVideo, id: 3, customName: 'パネルで足した動画' }];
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
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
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
  expect(sent[0]).toEqual({ key: 'POST /api/videos/bulk', body: { ids: [1, 2], addTags: ['入門'] } });
  await user.selectOptions(bar.getByLabelText('入れるテーマ'), '研究');
  expect(sent[1].body).toEqual({ ids: [1, 2], addThemeId: 7 });
});
test('動画の削除は、消えるものを示して確認する', async () => {
  videos[1].memoCount = 3;
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  await user.click(screen.getByRole('button', { name: 'この動画を削除' }));
  expect(screen.getByText('この動画と、メモ3件、学びノートを削除します。元に戻せません。')).toBeVisible();
  expect(sent).toEqual([]);
  await user.click(screen.getByRole('button', { name: '削除する' }));
  expect(sent[0].key).toBe('DELETE /api/videos/2');
});
test('テーマの追加、改名、削除ができる', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: 'テーマを追加' }));
  await user.type(screen.getByLabelText('テーマの名前'), 'デザイン{Enter}');
  expect(sent[0]).toEqual({ key: 'POST /api/themes', body: { name: 'デザイン', parentId: null } });
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await user.click(screen.getByRole('button', { name: '名前を変える' }));
  await user.clear(screen.getByLabelText('テーマの名前'));
  await user.type(screen.getByLabelText('テーマの名前'), '調査{Enter}');
  expect(sent[1]).toEqual({ key: 'PATCH /api/themes/7', body: { name: '調査' } });
  await user.click(screen.getByRole('button', { name: 'テーマを削除' }));
  expect(screen.getByText('テーマだけを削除します。中の動画は残ります。')).toBeVisible();
  await user.click(screen.getByRole('button', { name: '削除する' }));
  expect(sent[2].key).toBe('DELETE /api/themes/7');
});
test('自分用の名前とタグを直せる', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
  await user.click(screen.getByRole('button', { name: '自分用の名前を付ける' }));
  await user.type(screen.getByLabelText('自分用の名前'), 'ゼミ用{Enter}');
  expect(sent[0]).toEqual({ key: 'PATCH /api/videos/1', body: { customName: 'ゼミ用' } });
  await user.type(screen.getByLabelText('タグを追加'), '入門{Enter}');
  expect(sent[1]).toEqual({ key: 'PUT /api/videos/1/tags', body: { tags: ['重要', '入門'] } });
  await user.click(screen.getByRole('button', { name: 'タグ「重要」を外す' }));
  expect(sent[2].key).toBe('PUT /api/videos/1/tags');
});
test('利用不可の動画は、URLで示して再確認できる', async () => {
  videos = [{ ...sampleVideo, meta: null, unavailable: true }, videos[1]];
  await open();
  await user.click(screen.getByRole('button', { name: /watch\?v=v0000000001/ }));
  await user.click(screen.getByRole('button', { name: '再確認' }));
  expect(sent[0].key).toBe('POST /api/videos/1/refresh');
});
test('サーバーにつながらないときは知らせる', async () => {
  await open();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('failed'); }));
  await submit('u');
  expect(await screen.findByRole('alert')).toHaveTextContent('アプリに接続できません。起動しているか確かめてください');
});

describe('学びノート', () => {
  const title = () => screen.getByRole('heading', { level: 2, name: /二本目|統計学の基礎/ });
  test('書いてすぐ別の動画へ移っても、保存してから移る', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: /二本目/ }));
    await user.type(await screen.findByLabelText('ノートの文章'), '学び');
    await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
    await vi.waitFor(() => expect(title()).toHaveTextContent('統計学の基礎'));
    expect(sent.find(s => s.key === 'PUT /api/videos/2/note')!.body).toMatchObject({ baseRev: 0, blocks: [{ text: '学び' }] });
  });
  test('保存できなければ移らずに知らせ、入力を残す', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: /二本目/ }));
    await user.type(await screen.findByLabelText('ノートの文章'), '学び');
    replies['PUT /api/videos/2/note'] = { status: 500, body: { error: { code: 'internal', message: 'x' } } };
    await user.click(screen.getByRole('button', { name: /統計学の基礎/ }));
    expect(await screen.findByText(/学びノートを保存できていないため/)).toBeVisible();
    expect(title()).toHaveTextContent('二本目');
    expect(screen.getByLabelText('ノートの文章')).toHaveValue('学び');
  });
  test('広げて書く間は一覧を隠し、戻すと出す', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: /二本目/ }));
    await user.click(screen.getByRole('button', { name: '広げて書く' }));
    expect(screen.queryByRole('region', { name: '動画一覧' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '一覧に戻る' }));
    expect(screen.getByRole('region', { name: '動画一覧' })).toBeVisible();
  });
});
test('開いているテーマをもう一度押しても、一覧が消えない', async () => {
  await open();
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  await waitFor(() => expect(document.querySelectorAll('.item')).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: /^研究/ }));
  expect(document.querySelectorAll('.item')).toHaveLength(1);
});
describe('同じタブで離れて戻ったとき', () => {
  const visit = async () => { cleanup(); render(<App Detail={VideoDetail} keepPlace />); await screen.findByRole('button', { name: /^研究/ }); };
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  test('見ていた一覧、絞り込み、選んだ動画、書く場所に戻る', async () => {
    await visit();
    await user.click(screen.getByRole('button', { name: /^研究/ }));
    await user.selectOptions(screen.getByLabelText('タグで絞り込む'), '重要');
    await user.click(document.querySelector<HTMLElement>('.item .open')!);
    await user.click(await screen.findByRole('tab', { name: /時刻メモ/ }));
    await visit();
    expect(await screen.findByRole('heading', { name: '研究' })).toBeVisible();
    expect(await screen.findByRole('tab', { name: /時刻メモ/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('タグで絞り込む')).toHaveValue('重要');
  });
  test('その間にテーマが消えていたら、すべての動画を出す', async () => {
    replies['GET /api/videos?theme=99'] = { body: [] };
    sessionStorage.setItem('place', JSON.stringify({ view: 99, status: '', tag: '', selected: null, tab: 'note' }));
    await visit(); expect(await screen.findByRole('heading', { name: 'すべての動画' })).toBeVisible();
  });
  test('壊れた記録は使わない', async () => {
    sessionStorage.setItem('place', '{'); await visit();
    expect(screen.getByRole('heading', { name: 'すべての動画' })).toBeVisible();
  });
  test('頼まれなければ覚えない', async () => { await open(); expect(sessionStorage.getItem('place')).toBeNull(); });
});

test('保存が終わる前に別のテーマへ移っても、移った先の一覧が出る', async () => {
  let saved!: () => void;
  const patch = vi.spyOn(api, 'patchVideo').mockImplementation(() => new Promise(ok => { saved = () => ok(videos[1]!); }));
  await open();
  await user.click(screen.getByRole('button', { name: /二本目/ }));
  await user.selectOptions(await screen.findByLabelText('視聴状況'), 'watching');
  await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: /研究/ }));
  saved();
  await new Promise(ok => setTimeout(ok, 50));
  expect(await screen.findByRole('checkbox', { name: /統計学の基礎/ })).toBeVisible();
  patch.mockRestore();
});
describe('検索', () => {
  const openVideo = vi.fn();
  beforeEach(() => {
    openVideo.mockReset(); sessionStorage.clear();
    api.search = async q => q === '実例' ? [{ videoId: 2, hit: { kind: 'memo', text: '実例の話', timeSec: 125 } }] : q === '要点' ? [{ videoId: 2, hit: { kind: 'memo', text: '要点', timeSec: null } }] : [];
  });
  afterEach(() => { delete api.search; });
  const find = async (q: string) => { await user.clear(screen.getByRole('searchbox')); await user.type(screen.getByRole('searchbox'), q); };
  const show = async () => { render(<App Detail={VideoDetail} openVideo={openVideo} keepPlace />); await screen.findByRole('button', { name: /二本目/ }); };

  test('一致した動画だけを出し、該当箇所を押すとその場面を開く', async () => {
    await show(); await find('実例');
    await waitFor(() => expect(screen.queryByRole('button', { name: /統計学の基礎/ })).toBeNull());
    await user.click(await screen.findByRole('button', { name: /02:05.*実例の話/ }));
    await waitFor(() => expect(openVideo).toHaveBeenCalledWith(videos[1]!.youtubeId, 125));
    cleanup(); await show(); // 戻ると、検索した一覧に帰る
    expect(screen.getByRole('searchbox')).toHaveValue('実例');
    expect(await screen.findByRole('button', { name: /実例の話/ })).toBeVisible();
  });
  test('時刻のないメモなら、詳細のメモを開く', async () => {
    await show(); await find('要点');
    await user.click(await screen.findByRole('button', { name: /^メモ.*要点/ }));
    expect(await screen.findByRole('tab', { name: /時刻メモ/ })).toHaveAttribute('aria-selected', 'true');
    expect(openVideo).not.toHaveBeenCalled();
  });
  test('見つからなければ、そう出す', async () => {
    await show(); await find('ない語');
    expect(await screen.findByText(/「ない語」を含む動画はありません/)).toBeVisible();
  });
});
test('検索のないアプリでは、検索欄を出さない', async () => { await open(); expect(screen.queryByRole('searchbox')).toBeNull(); });
