// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { dump, fill } from '../../web/src/backup/sampleLibrary.ts';
import { backUp } from '../../web/src/backup/write.ts';
import type { LibraryDb } from '../../web/src/store/db.ts';
import { NOW, daysAgo, fakeDownloads, freshDb } from '../../web/src/testing.ts';
import { BackupAlert, BackupSettings, BackupTime } from './Backup.tsx';

let db: LibraryDb, down: ReturnType<typeof fakeDownloads>;
const user = userEvent.setup({ applyAccept: false });
const now = () => NOW, onRestored = vi.fn();
beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob); vi.stubGlobal('File', NodeFile); // jsdomのものは、保存場所に入れると中身が消える
  onRestored.mockReset(); localStorage.clear(); db = await freshDb(); down = fakeDownloads(); vi.stubGlobal('chrome', { downloads: down.downloads }); });
afterEach(() => { db.close(); vi.unstubAllGlobals(); });
const settings = () => act(async () => { render(<BackupSettings db={db} now={now} onRestored={onRestored} />); });
const press = (name: string) => user.click(screen.getByRole('button', { name }));
const asFiles = () => down.files.map(f => new File([f.blob], f.name.split('/').at(-1)!));
const choose = (files: File[]) => user.upload(screen.getByLabelText(/控えのフォルダ/), files);
const since = (d: Date) => db.put('state', { n: 1, since: d.toISOString() }, 'changes');

test('今すぐ取ると、できたことと日時が出る', async () => {
  await fill(db); await settings();
  expect(screen.getByText(/まだ取っていません/)).toBeVisible();
  await press('今すぐ控えを取る');
  expect(await screen.findByText('控えを取りました')).toBeVisible();
  expect(await screen.findByText(/最後の控え: 12月27日/)).toBeVisible();
  expect(down.files).toHaveLength(2);
});
test('空のときは、控えるものがないと出す', async () => {
  await settings(); await press('今すぐ控えを取る');
  expect(await screen.findByText(/控える動画がまだありません/)).toBeVisible();
});
test('取れなければ、理由を出す', async () => {
  await fill(db); down.fail = 'data-'; await settings();
  await press('今すぐ控えを取る');
  expect(await screen.findByRole('alert')).toHaveTextContent('空き容量');
});
test('何もないところへは、中身を見せてから、そのまま戻す', async () => {
  await fill(db); await backUp(db, NOW);
  const original = await dump(db), files = asFiles();
  db.close(); db = await freshDb(); down.files.length = 0;
  await settings(); await choose(files);
  expect(await screen.findByText(/動画3本、テーマ2個、メモ2件、ノート1件、画像1枚/)).toBeVisible();
  await press('この控えから戻す');
  expect(await screen.findByText(/戻しました/)).toBeVisible();
  expect(await dump(db)).toEqual(original);
  expect(down.files).toEqual([]);
  expect(onRestored).toHaveBeenCalled();
});
test('今のデータがあれば、先に控えを取り、確かめてから戻す', async () => {
  await fill(db); await backUp(db, NOW);
  const files = asFiles();
  await db.delete('videos', 3); await since(NOW); down.files.length = 0;
  localStorage.setItem('note-draft-1', '{}'); localStorage.setItem('other', '1');
  const before = await dump(db);
  await settings(); await choose(files);
  await press('この控えから戻す');
  const dialog = await screen.findByRole('dialog', { name: '控えから戻す' });
  expect(dialog).toHaveTextContent('置き換え');
  expect(down.names().filter(n => n.startsWith('data-'))).toHaveLength(1);
  expect(down.names()).not.toContain(files.find(f => f.name.startsWith('data-'))!.name); // 選んだ控えを、今の内容で上書きしない
  expect(await dump(db)).toEqual(before);
  await press('置き換える');
  await screen.findByText(/戻しました/);
  expect(await db.count('videos')).toBe(3);
  expect(Object.keys(localStorage)).toEqual(['other']); // 前の動画の下書きを、別の動画に出さない
});
test('先の控えを取れなければ、戻さない', async () => {
  await fill(db); await backUp(db, NOW);
  const files = asFiles(); await since(NOW); down.fail = 'images/'; down.files.length = 0;
  await settings(); await choose(files); await press('この控えから戻す');
  expect(await screen.findByRole('alert')).toHaveTextContent('控えを保存できませんでした');
  expect(screen.queryByRole('dialog')).toBeNull();
});
test('画像が欠けていれば枚数を示す', async () => {
  const file = await fill(db); await backUp(db, NOW); await settings();
  await choose(asFiles().filter(f => f.name !== file));
  expect(await screen.findByText(/画像が1枚、見つからないか壊れています/)).toBeVisible();
});
test('どの控えかを、取った日時で選べる。日時が読めないものは、ファイル名の日付で示す', async () => {
  await fill(db); await backUp(db, daysAgo(400)); await backUp(db, NOW, { fresh: true, all: true });
  await settings(); await choose([...asFiles(), new File(['{'], 'data-2026-12-20-zzzz.json')]);
  const list = await screen.findByLabelText(/どの控えに戻しますか/);
  const shown = (d: Date) => d.toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  expect([...list.querySelectorAll('option')].map(o => o.textContent)).toEqual([shown(NOW), '2026-12-20（日時を読み取れません）', shown(daysAgo(400))]);
  await user.selectOptions(list, shown(daysAgo(400)));
  expect(await screen.findByText(/の控え: 動画3本/)).toHaveTextContent(`${daysAgo(400).getMonth() + 1}月`);
});
test('同じ分に取った控えは、印でも見分けられる', async () => {
  await fill(db); await backUp(db, NOW); await backUp(db, NOW, { fresh: true, all: true });
  await settings(); await choose(asFiles());
  const names = [...(await screen.findByLabelText(/どの控えに戻しますか/)).querySelectorAll('option')].map(o => o.textContent!);
  expect(new Set(names).size).toBe(2);
  for (const n of names) expect(n).toMatch(/（[a-z0-9]{4}）$/);
});
test('同じフォルダを続けて選んでも、もう一度確かめる', async () => {
  await fill(db); await backUp(db, NOW); const files = asFiles();
  await settings(); await choose(files);
  await press('この控えから戻す'); await screen.findByRole('dialog'); await press('置き換える'); await screen.findByText(/戻しました/);
  expect(screen.queryByRole('button', { name: 'この控えから戻す' })).toBeNull();
  await choose(files);
  expect(await screen.findByRole('button', { name: 'この控えから戻す' })).toBeVisible();
});
test('控えのないフォルダと、壊れた控えでは、戻すボタンを出さない', async () => {
  await settings();
  await choose([new File(['x'], 'a.txt')]);
  expect(await screen.findByRole('alert')).toHaveTextContent('控えが見つかりません');
  await choose([new File(['{'], 'data-2026-12-27-aaaa.json')]);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('壊れています'));
  expect(screen.queryByRole('button', { name: 'この控えから戻す' })).toBeNull();
});
test('変更があるのに3日取れていなければ、目立つ形で知らせる。2日なら出さない', async () => {
  await since(daysAgo(3));
  const { unmount } = await act(async () => render(<BackupAlert db={db} now={now} />));
  expect(await screen.findByRole('alert')).toHaveTextContent('控え');
  unmount();
  await since(daysAgo(2));
  await act(async () => { render(<BackupAlert db={db} now={now} />); });
  expect(screen.queryByRole('alert')).toBeNull();
});
test('失敗したら知らせ、もう一度取れたら消える', async () => {
  await fill(db); down.fail = 'data-';
  await act(async () => { render(<><BackupAlert db={db} now={now} /><BackupTime db={db} now={now} /></>); });
  await backUp(db, NOW).catch(() => {});
  expect(await screen.findByRole('alert')).toHaveTextContent('空き容量');
  down.fail = '';
  await press('もう一度控えを取る');
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(await screen.findByText(/最後の控え: 12月27日/)).toBeVisible();
});
