// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, api } from '../api.ts';
import type { ImportResult } from '../shared/types.ts';
import { vid } from '../testing.ts';
import * as account from '../youtube/account.ts';
import { PlaylistsDialog } from './Playlists.tsx';

const user = userEvent.setup(), onClose = vi.fn(), onImported = vi.fn(), onLogin = vi.fn(), onLogout = vi.fn();
const list = [
  { id: 'A', title: '統計', channelTitle: '私のチャンネル', thumbnailUrl: 'm', count: 12, privacy: 'private' },
  { id: 'B', title: '音楽', channelTitle: '私のチャンネル', thumbnailUrl: '', count: 0, privacy: 'public' },
];
const result = (over: Partial<ImportResult> = {}): ImportResult => ({ added: 1, existing: 0, unavailable: 0, videoIds: [1], stopped: null, ...over });
const read = vi.spyOn(api, 'myPlaylists'), inside = vi.spyOn(api, 'playlistVideos'), add = vi.spyOn(api, 'importVideos');
const login = vi.spyOn(account, 'login'), logout = vi.spyOn(account, 'logout');
const noLogin = new ApiError('login', 'Googleへのログインが必要です');
const page = (ns: number[], next?: string, hidden = 0) => ({
  videos: ns.map(n => ({ youtubeId: vid(n), title: `題名${n}`, channelTitle: '局', thumbnailUrl: '', durationSec: 600 })), hidden, next,
});
beforeEach(() => {
  for (const f of [read, inside, add, login, logout, onClose, onImported, onLogin, onLogout]) f.mockReset();
  login.mockResolvedValue(); logout.mockResolvedValue(); read.mockResolvedValue(list); add.mockResolvedValue(result());
});
afterEach(cleanup);
const show = () => render(<PlaylistsDialog themes={[{ id: 7, name: '研究', parentId: null, position: 0, videoCount: 0 }]} themeId={null}
  known={new Set([vid(1)])} onClose={onClose} onImported={onImported} onLogin={onLogin} onLogout={onLogout} />);
const button = () => screen.findByRole('button', { name: 'Googleでログイン' });
const names = () => screen.getAllByRole('checkbox').map(x => (x as HTMLInputElement).labels![0]!.textContent);

test('ログインすると、一覧が出る。ログアウトすると、ログインの案内に戻る', async () => {
  read.mockRejectedValueOnce(noLogin);
  show();
  await user.click(await button());
  expect(await screen.findByRole('button', { name: /統計.*12本・非公開/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /音楽.*0本・公開/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /高く評価した動画/ })).toBeVisible();
  expect(screen.getByText(/私のチャンネル/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'ログアウト' }));
  expect(await button()).toBeVisible();
  expect([logout, onLogin, onLogout].map(f => f.mock.calls.length)).toEqual([1, 1, 1]);
  expect(screen.queryByRole('button', { name: /統計|高く評価/ })).toBeNull();
});
test('ログインできなければ理由を出し、もう一度試せる', async () => {
  read.mockRejectedValueOnce(noLogin); login.mockRejectedValueOnce(new Error('ログインが終わっていません'));
  show();
  await user.click(await button());
  expect(await screen.findByRole('alert')).toHaveTextContent('ログインが終わっていません');
  await user.click(await button());
  expect(await screen.findByRole('button', { name: /統計/ })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
test('プレイリストの動画を選んで、テーマに追加する。続きも読める', async () => {
  inside.mockResolvedValueOnce(page([1, 2], 'N', 1)).mockResolvedValueOnce(page([3, 2]));
  show();
  await user.click(await screen.findByRole('button', { name: /統計/ }));
  expect(await screen.findByLabelText(/題名1.*登録済み/)).not.toBeChecked();
  expect(screen.getByText(/見られない動画が1本/)).toBeVisible();
  expect(screen.getByRole('button', { name: '追加する動画を選ぶ' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: '続きを読み込む' }));
  await screen.findByLabelText(/題名3/);
  expect(names()).toHaveLength(3); // 重なった動画は1つにする
  expect(inside.mock.calls.map(c => c.slice(0, 2))).toEqual([['A', undefined], ['A', 'N']]);
  await user.click(screen.getByLabelText(/題名3/)); await user.click(screen.getByLabelText(/題名1/));
  await user.selectOptions(screen.getByLabelText('追加先'), '研究');
  await user.click(screen.getByRole('button', { name: '2本を追加' }));
  expect(add).toHaveBeenCalledWith([vid(1), vid(3)], 7); // 押した順でなく、並び順
  expect(onImported).toHaveBeenCalledWith(result());
  expect(onClose).toHaveBeenCalledOnce();
});
test('まとめて選ぶと、登録済みを除いて選ぶ。戻ると一覧に帰る', async () => {
  inside.mockResolvedValue(page([1, 2, 3]));
  show();
  await user.click(await screen.findByRole('button', { name: /高く評価/ }));
  await user.click(await screen.findByRole('button', { name: 'すべて選ぶ' }));
  expect(inside.mock.calls[0]![0]).toBe('LL');
  expect(screen.getByRole('button', { name: '2本を追加' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: '選択を外す' }));
  expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(3);
  await user.click(screen.getByRole('button', { name: '一覧へ戻る' }));
  expect(await screen.findByRole('button', { name: /統計/ })).toBeVisible();
  expect(read).toHaveBeenCalledOnce();
});
test('読めなければ理由を出し、もう一度読める。追加が途中で止まれば、窓を閉じずに伝える', async () => {
  inside.mockRejectedValueOnce(new Error('接続できませんでした')).mockRejectedValueOnce(noLogin).mockResolvedValueOnce(page([2]));
  show();
  await user.click(await screen.findByRole('button', { name: /統計/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('接続できませんでした');
  await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
  await user.click(await button()); // ログインが切れていたら、ログインして読み直す
  await user.click(await screen.findByLabelText(/題名2/));
  add.mockResolvedValue(result({ added: 0, videoIds: [], stopped: { reason: 'login' } }));
  await user.click(screen.getByRole('button', { name: '1本を追加' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ログインが必要');
  expect(onClose).not.toHaveBeenCalled();
  await user.click(await button());
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.getByRole('button', { name: '1本を追加' })).toBeEnabled();
});
