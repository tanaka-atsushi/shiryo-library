import 'fake-indexeddb/auto';
import { NOW, daysAgo, fakeDownloads, freshDb, images, mixedDoc, pictureNode, textDoc, vid } from '../testing.ts';
import type { LibraryDb } from '../store/db.ts';
import { saveImage } from '../store/images.ts';
import { saveNote } from '../store/notes.ts';
import { createTheme } from '../store/themes.ts';
import { deleteVideo, insertVideo } from '../store/videos.ts';
import { backupsIn, checkBackup, restore } from './restore.ts';
import { dump, fill } from './sampleLibrary.ts';
import { restoreDownloads } from './files.ts';
import { backUp, lastBackup } from './write.ts';

let db: LibraryDb, down: ReturnType<typeof fakeDownloads>;
beforeEach(async () => { db = await freshDb(); down = fakeDownloads(); vi.stubGlobal('chrome', { downloads: down.downloads }); });
afterEach(() => { db.close(); vi.unstubAllGlobals(); });

const asFiles = () => down.files.map(f => new File([f.blob], f.name.split('/').at(-1)!));
const dataFiles = () => down.names().filter(n => n.startsWith('data-'));
const dataText = () => down.files.findLast(f => f.name.includes('/data-'))!.blob.text();
const check = async (files = asFiles()) => checkBackup(files, (await backupsIn(files))[0]!.file);
const withData = (edit: (d: any) => unknown) => async () => {
  const d = JSON.parse(await dataText());
  const text = edit(d);
  return [new File([typeof text === 'string' ? text : JSON.stringify(d)], 'data-2026-12-27-aaaa.json'), ...asFiles().filter(f => !f.name.startsWith('data-'))];
};

describe('控えを取る', () => {
  test('決まったフォルダに、日付と印の付いたデータと、画像を書く。Chromeのダウンロードの一覧には残さない', async () => {
    const file = await fill(db);
    expect(await backUp(db, NOW)).toBe('done');
    expect(down.files[0]!.name).toBe(`資料ライブラリの控え/images/${file}`); // 画像が先
    expect(down.files[1]!.name).toMatch(/^資料ライブラリの控え\/data-2026-12-27-[a-z0-9]{4}\.json$/);
    expect(await lastBackup(db)).toBe(NOW.toISOString());
    expect(down.erased).toHaveLength(2);
  });
  test('取るたびに、前の控えを残して新しいファイルにし、画像もそろえて書く', async () => {
    const file = await fill(db); await backUp(db, NOW);
    down.files.splice(0); await backUp(db, NOW);
    expect(down.names()).toEqual([`images/${file}`, expect.stringMatching(/^data-/)]);
    await backUp(db, NOW);
    expect(new Set(dataFiles()).size).toBe(2);
  });
  test('YouTubeの情報は入らない', async () => {
    await fill(db); await backUp(db, NOW);
    const text = await dataText();
    expect(text).toContain('時刻のあるメモ');
    expect(text).not.toContain('YouTubeの題名');
    expect(text).not.toContain('ytimg');
  });
  test('空のライブラリでは控えを取らない', async () => {
    expect(await backUp(db, NOW)).toBe('empty');
    expect(down.files).toEqual([]); expect(await lastBackup(db)).toBeUndefined();
  });
  test('ノートで使っていない画像は書かない', async () => {
    await fill(db);
    const { file } = await saveImage(db, new Blob([images.jpg()]), NOW);
    await backUp(db, NOW);
    expect(down.names()).not.toContain(`images/${file}`);
  });
  test.each(['images/', 'data-'])('%sを書けなければ、取れたことにせず理由を伝え、ダウンロードの表示も戻す', async fail => {
    await fill(db);
    down.fail = fail;
    await expect(backUp(db, NOW)).rejects.toThrow('空き容量');
    expect(await lastBackup(db)).toBeUndefined();
    expect(down.ui.at(-1)).toEqual({ enabled: true });
    down.fail = '';
    expect(await backUp(db, NOW)).toBe('done');
  });
  test('途中で画面が閉じて消えたままの表示を戻す。ほかの画面が書いている間は触らない', async () => {
    await restoreDownloads(); expect(down.ui).toEqual([{ enabled: true }]);
    await fill(db); down.ui.length = 0; down.during = async () => { await restoreDownloads(); };
    await backUp(db, NOW);
    expect(down.ui).toEqual([{ enabled: false }, { enabled: true }]);
  });
});

describe('控えから戻す', () => {
  test('自分のデータが、順番、書き込みの線、画像の中身まで元どおりになる', async () => {
    await fill(db);
    const original = await dump(db);
    await backUp(db, NOW);
    const next = await freshDb();
    const counts = await restore(next, await check(), NOW);
    expect(await dump(next)).toEqual(original);
    expect(counts).toEqual({ videos: 3, themes: 2, memos: 2, notes: 1, images: 1 });
    expect((await insertVideo(next, { youtubeId: vid(8), sourceUrl: '' }, NOW)).id).toBe(4); // 番号も続きから
    next.close();
  });
  test('今の内容と置き換え、混ざらない', async () => {
    await fill(db); await backUp(db, NOW);
    const checked = await check(), original = await dump(db);
    await deleteVideo(db, 1); await createTheme(db, '後から', null); await insertVideo(db, { youtubeId: vid(7), sourceUrl: '' }, NOW);
    await restore(db, checked, NOW);
    expect(await dump(db)).toEqual(original);
    expect(await db.getAll('meta')).toEqual([]);
  });
  test('画像が欠けていれば枚数が分かり、残りは戻せる', async () => {
    const file = await fill(db); await backUp(db, NOW);
    const checked = await check(asFiles().filter(f => f.name !== file));
    expect(checked.missingImages).toEqual([file]);
    expect(await restore(db, checked, NOW)).toMatchObject({ notes: 1, images: 0 });
  });
  test('中に書かれた日時の新しい順に並べる。写したときに変わる、ファイルの日時は使わない', async () => {
    const f = (name: string, at?: string, lastModified = 0) => new File([at ? JSON.stringify({ formatVersion: 1, exportedAt: at }) : '{'], name, { lastModified });
    const [a, b, c] = ['2026-12-26T03:00:00.000Z', '2026-12-27T03:00:00.000Z', '2026-12-27T04:00:00.000Z'];
    const found = await backupsIn([f('data-2026-12-26-aaaa.json', a, 9), f('memo.json'), f('data-2026-12-27-cccc.json', undefined, 9), f('data-2026-12-27-aaaa.json', b, 2), f('data-2026-12-27-bbbb.json', c, 1)]);
    expect(found.map(x => [x.file.name.slice(5, 20), x.at])).toEqual([
      ['2026-12-27-bbbb', c], ['2026-12-27-aaaa', b], ['2026-12-27-cccc', null], ['2026-12-26-aaaa', a]]);
  });
  test('タグが100個を超えている動画があっても、戻せる', async () => {
    await fill(db);
    const tags = Array.from({ length: 101 }, (_, i) => `t${1000 + i}`);
    await db.put('videos', { ...(await db.get('videos', 1))!, tags });
    await backUp(db, NOW);
    expect((await check()).backup.videos.find(v => v.id === 1)!.tags).toEqual(tags);
  });
  test('動画に名前を付けられた頃の控えも戻せる。名前は戻さない', async () => {
    await fill(db); await backUp(db, NOW);
    await restore(db, await check(await withData(d => { d.videos[0].customName = '前に付けた名前'; })()), NOW);
    expect(await db.count('videos')).toBe(3); expect((await db.getAll('videos')).some(v => 'customName' in v)).toBe(false);
  });
  test('書式のない頃の控えも戻せる。画像の説明は文章になる', async () => {
    const file = await fill(db); await backUp(db, NOW);
    const ink = [{ tool: 'pen', color: '#e0263c', width: 6, points: [[1, 2]] }];
    const old = (blocks: object[]) => withData(d => { d.formatVersion = 1; const { doc: _, ...n } = d.notes[0]; d.notes[0] = { ...n, blocks }; })();
    const checked = await check(await old([{ id: 'a', kind: 'text', text: '前の文' }, { id: 'b', kind: 'image', file, ratio: 0.5, timeSec: 75, caption: '図', ink }]));
    expect(await restore(db, checked, NOW)).toMatchObject({ notes: 1, images: 1 });
    expect((await db.get('notes', 1))!.doc).toEqual(mixedDoc('前の文', pictureNode(file, ink as never), '図'));
    expect((await db.get('videos', 1))!.hasNote).toBe(true);
    await expect(old([{ id: 'b', kind: 'image', file: '../x.png', ratio: 0.5, timeSec: null, caption: '', ink }]).then(check)).rejects.toThrow('壊れています');
  });
  test('版の番号が同じでも、戻す前のノートの続きでは上書きできない', async () => {
    await fill(db); await backUp(db, NOW);
    const checked = await check();
    const open = { ...(await db.get('notes', 1))!, updatedAt: daysAgo(1).toISOString(), doc: textDoc('戻す前の内容') };
    await db.put('notes', open);
    await restore(db, checked, NOW);
    expect((await db.get('notes', 1))!.doc).toEqual(checked.backup.notes[0]!.doc);
    await expect(saveNote(db, 1, open.rev, open.doc, NOW)).rejects.toMatchObject({ code: 'conflict' });
  });
  test.each<[string, (d: any) => unknown, string]>([
    ['壊れたJSON', () => '{"formatVersion":1,', '壊れています'],
    ['新しすぎる形式', d => { d.formatVersion = 3; }, '新しい版'],
    ['控えでないJSON', () => '[]', '壊れています'],
    ['ない動画へのメモ', d => { d.memos[0].videoId = 99; }, '壊れています'],
    ['ない動画のノート', d => { d.notes[0].videoId = 99; }, '壊れています'],
    ['ないテーマの中身', d => { d.themeVideos[0].themeId = 99; }, '壊れています'],
    ['ない親テーマ', d => { d.themes[1].parentId = 99; }, '壊れています'],
    ['重なった番号', d => { d.videos[1].id = d.videos[0].id; }, '壊れています'],
    ['重なった動画', d => { d.videos[1].youtubeId = d.videos[0].youtubeId; }, '壊れています'],
    ['フォルダの外を指す画像', d => { d.notes[0].doc.content[1].attrs.file = '../x.png'; }, '壊れています'],
  ])('%sは断る', async (_, edit, message) => {
    await fill(db); await backUp(db, NOW);
    await expect(check(await withData(edit)())).rejects.toThrow(message);
  });
  test.each([['画像でない', ['<html>']], ['空の', []]])('%s画像は、ないものとして数え、残りは戻せる', async (_, parts) => {
    const file = await fill(db); await backUp(db, NOW);
    const checked = await check(asFiles().map(f => f.name === file ? new File(parts, file) : f));
    expect(checked.missingImages).toEqual([file]);
    expect(await restore(db, checked, NOW)).toMatchObject({ notes: 1, images: 0 });
  });
  test('読み取れない画像も、ないものとして数える', async () => {
    const file = await fill(db); await backUp(db, NOW);
    const files = asFiles();
    files.find(f => f.name === file)!.arrayBuffer = async () => { throw new DOMException('x', 'NotReadableError'); };
    expect((await check(files)).missingImages).toEqual([file]);
  });
  test('書き込みの途中で失敗したら、何も変えない', async () => {
    await fill(db); await backUp(db, NOW);
    const checked = await check(), before = await dump(db);
    checked.backup.videos.push({ ...checked.backup.videos[0]!, id: 50 }); // 同じ動画は2つ入らない
    await expect(restore(db, checked, NOW)).rejects.toThrow();
    expect(await dump(db)).toEqual(before);
  });
});
