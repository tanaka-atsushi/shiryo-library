// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { dump, fill } from './backup/sampleLibrary.ts';
import { backUp } from './backup/write.ts';
import type { LibraryDb } from './store/db.ts';
import { NOW, daysAgo, fakeDownloads, freshDb } from './testing.ts';
import { BackupSettings, BackupTime } from './Backup.tsx';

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

test('今すぐ取ると、できたことと日時が出る。整理ページの日時も変わる', async () => {
  await fill(db); await act(async () => { render(<BackupTime db={db} />); }); await settings();
  expect(screen.getByText(/まだ取っていません/)).toBeVisible();
  await press('今すぐ控えを取る');
  expect(await screen.findByText('控えを取りました')).toBeVisible();
  await waitFor(() => expect(screen.getAllByText(/最後の控え: 12月27日/)).toHaveLength(2));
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
test('今のデータがあれば、消えることを確かめてから戻す。控えは勝手に取らない', async () => {
  await fill(db); await backUp(db, NOW);
  const files = asFiles();
  await db.delete('videos', 3); down.files.length = 0;
  localStorage.setItem('note-draft-1', '{}'); localStorage.setItem('other', '1');
  const before = await dump(db);
  await settings(); await choose(files);
  await press('この控えから戻す');
  const dialog = await screen.findByRole('dialog', { name: '控えから戻す' });
  expect(dialog).toHaveTextContent('今の内容は消え'); expect(dialog).toHaveTextContent('今すぐ控えを取る');
  expect(await dump(db)).toEqual(before);
  await press('置き換える');
  await screen.findByText(/戻しました/);
  expect(await db.count('videos')).toBe(3);
  expect(down.files).toEqual([]);
  expect(Object.keys(localStorage)).toEqual(['other']); // 前の動画の下書きを、別の動画に出さない
});
test('画像が欠けていれば枚数を示す', async () => {
  const file = await fill(db); await backUp(db, NOW); await settings();
  await choose(asFiles().filter(f => f.name !== file));
  expect(await screen.findByText(/画像が1枚、見つからないか壊れています/)).toBeVisible();
});
test('どの控えかを、取った日時で選べる。日時が読めないものは、ファイル名の日付で示す', async () => {
  await fill(db); await backUp(db, daysAgo(400)); await backUp(db, NOW);
  await settings(); await choose([...asFiles(), new File(['{'], 'data-2026-12-20-zzzz.json')]);
  const list = await screen.findByLabelText(/どの控えに戻しますか/);
  const shown = (d: Date) => d.toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  expect([...list.querySelectorAll('option')].map(o => o.textContent)).toEqual([shown(NOW), '2026-12-20（日時を読み取れません）', shown(daysAgo(400))]);
  await user.selectOptions(list, shown(daysAgo(400)));
  expect(await screen.findByText(/の控え: 動画3本/)).toHaveTextContent(`${daysAgo(400).getMonth() + 1}月`);
});
test('同じ分に取った控えは、印でも見分けられる', async () => {
  await fill(db); await backUp(db, NOW); await backUp(db, NOW);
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
