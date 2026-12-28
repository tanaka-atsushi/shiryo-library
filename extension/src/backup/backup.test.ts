import 'fake-indexeddb/auto';
import { NOW, daysAgo, fakeDownloads, freshDb, images, mixedDoc, pictureNode, textDoc, vid } from '../testing.ts';
import type { LibraryDb } from '../store/db.ts';
import { saveImage } from '../store/images.ts';
import { saveNote } from '../store/notes.ts';
import { createTheme } from '../store/themes.ts';
import { deleteVideo, insertVideo, putMeta, updateVideo } from '../store/videos.ts';
import { metaAt } from '../testing.ts';
import { backupsIn, checkBackup, restore } from './restore.ts';
import { dump, fill } from './sampleLibrary.ts';
import { backUp, backupState } from './write.ts';

let db: LibraryDb, down: ReturnType<typeof fakeDownloads>;
beforeEach(async () => { db = await freshDb(); down = fakeDownloads(); vi.stubGlobal('chrome', { downloads: down.downloads });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }).setTimerTickMode('nextTimerAsync'); // 待つ時間を飛ばす
});
afterEach(() => { vi.useRealTimers(); db.close(); vi.unstubAllGlobals(); });

const asFiles = () => down.files.map(f => new File([f.blob], f.name.split('/').at(-1)!));
const dataFiles = () => down.names().filter(n => n.startsWith('data-'));
const dataText = () => down.files.findLast(f => f.name.includes('/data-'))!.blob.text();
const change = () => updateVideo(db, 2, { customName: crypto.randomUUID() });
const check = async (files = asFiles()) => checkBackup(files, (await backupsIn(files))[0]!.file);
const withData = (edit: (d: any) => unknown) => async () => {
  const d = JSON.parse(await dataText());
  const text = edit(d);
  return [new File([typeof text === 'string' ? text : JSON.stringify(d)], 'data-2026-12-27-aaaa.json'), ...asFiles().filter(f => !f.name.startsWith('data-'))];
};

describe('控えを取る', () => {
  test('決まったフォルダに、日付と印の付いたデータと、画像を書く', async () => {
    const file = await fill(db);
    expect(await backUp(db, NOW)).toBe('done');
    expect(down.files[0]!.name).toBe(`資料ライブラリの控え/images/${file}`); // 画像が先
    expect(down.files[1]!.name).toMatch(/^資料ライブラリの控え\/data-2026-12-27-[a-z0-9]{4}\.json$/);
    expect(await backupState(db)).toMatchObject({ at: NOW.toISOString(), problem: undefined, since: undefined });
    expect(down.erased).toHaveLength(1); // 一覧を埋めないよう、フォルダが残っているか確かめる1件だけにする
    await change(); await backUp(db, NOW);
    expect(down.erased).toHaveLength(2);
  });
  test('YouTubeの情報は入らない', async () => {
    await fill(db); await backUp(db, NOW);
    const text = await dataText();
    expect(text).toContain('自分の名前');
    expect(text).not.toContain('YouTubeの題名');
    expect(text).not.toContain('ytimg');
  });
  test('空のライブラリでは控えを取らない', async () => {
    expect(await backUp(db, NOW)).toBe('empty');
    expect(down.files).toEqual([]);
  });
  test('変更がなければ書かず、控え済みの画像は書き直さない', async () => {
    await fill(db); await backUp(db, NOW);
    const [name] = dataFiles();
    down.files.length = 0;
    expect(await backUp(db, NOW)).toBe('unchanged');
    expect(down.files).toEqual([]);
    await change();
    expect(await backUp(db, NOW)).toBe('done');
    expect(down.names()).toEqual([name]);
  });
  test('YouTubeの情報だけが変わったときは、書かない', async () => {
    await fill(db); await backUp(db, NOW);
    down.files.length = 0;
    await putMeta(db, 1, metaAt(NOW, { title: '新しい題名' }));
    expect(await backUp(db, NOW)).toBe('unchanged');
    expect((await backupState(db)).since).toBeUndefined();
  });
  test('自分で取るときは、控え済みの画像も書き、欠けのない控えにする', async () => {
    const file = await fill(db);
    await backUp(db, NOW);
    down.files.length = 0;
    expect(await backUp(db, NOW, { all: true })).toBe('done');
    expect(down.names()[0]).toBe(`images/${file}`);
    expect(down.names()).toHaveLength(2);
  });
  test('控えのフォルダが消えていたら、変更がなくても、控え済みの画像を含めて書き直す', async () => {
    const file = await fill(db); await backUp(db, NOW);
    const [name] = dataFiles();
    down.files.length = 0; down.removeFolder();
    expect(await backUp(db, NOW)).toBe('done');
    expect(down.names()).toEqual([`images/${file}`, name]);
    down.files.length = 0;
    expect(await backUp(db, NOW)).toBe('unchanged');
  });
  test('フォルダが消えた知らせが遅れても、ほかのダウンロードの知らせが先に来ても、画像を含めて書き直す', async () => {
    const file = await fill(db); await backUp(db, NOW);
    down.files.length = 0; down.removeFolder(); down.slow = 1500; await change();
    setTimeout(down.other, 500);
    expect(await backUp(db, NOW)).toBe('done');
    expect(down.names()).toContain(`images/${file}`);
  });
  test('ダウンロード先が変わったら、新しい場所に控え済みの画像も書く', async () => {
    const file = await fill(db); await backUp(db, NOW);
    down.files.length = 0; down.folder = 'D:\\DL';
    await change(); await backUp(db, NOW);
    expect(down.names()).toContain(`images/${file}`);
    down.files.length = 0; await change(); await backUp(db, NOW);
    expect(down.names()).not.toContain(`images/${file}`);
  });
  test('失敗の知らせは、新しい変更がなくても、取り直すと消える', async () => {
    await fill(db); await backUp(db, NOW);
    down.fail = 'data-'; await backUp(db, NOW, { all: true }).catch(() => {}); down.fail = '';
    await backUp(db, NOW);
    expect((await backupState(db)).problem).toBeUndefined();
  });
  test('ノートで使っていない画像は書かない', async () => {
    await fill(db);
    const { file } = await saveImage(db, new Blob([images.jpg()]), NOW);
    await backUp(db, NOW);
    expect(down.names()).not.toContain(`images/${file}`);
  });
  test('日が変わると、新しいファイルにする', async () => {
    await fill(db); await backUp(db, daysAgo(1));
    await change(); await backUp(db, NOW);
    expect(dataFiles().map(n => n.slice(5, 15))).toEqual(['2026-12-26', '2026-12-27']);
  });
  test('入れ直して1本足しても、同じ日の前の控えを上書きしない', async () => {
    await fill(db); await backUp(db, NOW);
    const again = await freshDb();
    await insertVideo(again, { youtubeId: vid(9), sourceUrl: '' }, NOW);
    await backUp(again, NOW);
    again.close();
    expect(new Set(dataFiles()).size).toBe(2);
  });
  test('2つの画面が同時に始めても、控えは1回だけ', async () => {
    await fill(db);
    expect((await Promise.all([backUp(db, NOW), backUp(db, NOW)])).sort()).toEqual(['done', 'unchanged']);
    expect(dataFiles()).toHaveLength(1);
  });
  test('書いている間の変更は、まだ控えていない変更として残る', async () => {
    await fill(db);
    down.during = async () => { down.during = async () => {}; await change(); };
    expect(await backUp(db, NOW)).toBe('done');
    expect((await backupState(db)).since).toBeDefined();
    expect(await backUp(db, NOW)).toBe('done');
  });
  test.each(['images/', 'data-'])('%sを書けなければ、控え済みにせず理由を残し、ダウンロードの表示も戻す', async fail => {
    await fill(db);
    down.fail = fail;
    await expect(backUp(db, NOW)).rejects.toThrow('空き容量');
    expect(await backupState(db)).toMatchObject({ at: undefined, problem: expect.stringContaining('空き容量'), since: expect.any(String) });
    expect(down.ui.at(-1)).toEqual({ enabled: true });
    if (fail === 'images/') expect((await db.getAll('images'))[0]!.backedUp).toBe(false);
    down.fail = '';
    expect(await backUp(db, NOW)).toBe('done');
    expect((await backupState(db)).problem).toBeUndefined();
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
  test('戻した後の控えは、戻す直前の控えを上書きしない', async () => {
    await fill(db); await backUp(db, NOW);
    await restore(db, await check(), NOW);
    expect(await backUp(db, NOW)).toBe('done');
    expect(new Set(dataFiles()).size).toBe(2);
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
