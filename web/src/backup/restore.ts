import type { Note } from '../../../shared/types.ts';
import { write, type LibraryDb } from '../store/db.ts';
import { TYPES, detectImage } from '../store/images.ts';
import { imagesOf, parseBackup, type Backup } from './format.ts';

/** missingImagesは、見つからないか壊れている画像 */
export type Checked = { backup: Backup; images: { file: string; blob: Blob }[]; missingImages: string[] };
export type Counts = { videos: number; themes: number; memos: number; notes: number; images: number };
export const countsOf = ({ backup: b, images }: Checked): Counts =>
  ({ videos: b.videos.length, themes: b.themes.length, memos: b.memos.length, notes: b.notes.length, images: images.length });

/** dayとmarkはファイル名の日付と印。atは取った日時で、読み取れなければnull */
export type Listed = { file: File; day: string; mark: string; at: string | null };
/** 選んだフォルダの中の控えを、新しい順に。大きい控えもあるので、日時の書いてある先頭だけを読む */
export async function backupsIn(files: File[]): Promise<Listed[]> {
  const listed = await Promise.all(files.flatMap(file => {
    const [, day, mark] = /^data-(\d{4}-\d\d-\d\d)-([a-z0-9]{4})\.json$/.exec(file.name) ?? [];
    if (!day || !mark) return [];
    return file.slice(0, 200).text().catch(() => '').then((head): Listed => {
      const at = /"exportedAt":"([^"]+)"/.exec(head)?.[1];
      return { file, day, mark, at: at && !Number.isNaN(Date.parse(at)) ? at : null };
    });
  }));
  // 日時を読み取れないものは、その日の最後に置く
  const time = (b: Listed) => Date.parse(b.at ?? `${b.day}T00:00`);
  return listed.sort((a, b) => time(b) - time(a));
}

/** 戻す前に、すべてのファイルを読んで確かめる */
export async function checkBackup(files: File[], data: File): Promise<Checked> {
  const backup = parseBackup(await data.text());
  const byName = new Map(files.map(f => [f.name, f]));
  const images: Checked['images'] = [], missingImages: string[] = [];
  for (const file of imagesOf(backup)) {
    // 画像が1枚だめでも、ほかのメモやノートは戻せるようにする
    const bytes = await byName.get(file)?.arrayBuffer().catch(() => null);
    const kind = bytes && detectImage(new Uint8Array(bytes));
    if (!kind) { missingImages.push(file); continue; }
    images.push({ file, blob: new Blob([bytes], { type: TYPES[kind] }) });
  }
  return { backup, images, missingImages };
}

/** 今の内容をすべて置き換える。途中で失敗したら、何も変えない */
export async function restore(db: LibraryDb, checked: Checked, now: Date): Promise<Counts> {
  const { videos, themes, themeVideos, memos, notes } = checked.backup;
  const written = new Set(notes.filter(n => n.blocks.some(b => b.kind === 'image' || b.text.trim() !== '')).map(n => n.videoId));
  await write(db, async tx => {
    // 版の番号は、内容ごとに変わるようにする。同じ番号だと、開いたままのノートの続きで、戻した内容を上書きできてしまう
    const old = new Map((await tx.objectStore('notes').getAll()).map(n => [n.videoId, n]));
    const revOf = (n: Note) => {
      const now = old.get(n.videoId);
      return !now || (now.rev === n.rev && now.updatedAt === n.updatedAt) ? n.rev : Math.max(n.rev, now.rev + 1);
    };
    for (const name of ['videos', 'meta', 'themes', 'themeVideos', 'memos', 'notes', 'images'] as const) await tx.objectStore(name).clear();
    // 次の控えを新しい名前で書くため、印を捨てる。同じ名前だと、戻す直前の控えを上書きする
    const state = tx.objectStore('state');
    const { mark: _, hash: _h, ...rest } = await state.get('backup') as Record<string, unknown> | undefined ?? {};
    await state.put(rest, 'backup');
    await Promise.all([
      ...videos.map(v => tx.objectStore('videos').add({ ...v, unavailable: false, hasNote: written.has(v.id) })),
      ...themes.map(t => tx.objectStore('themes').add(t)), ...themeVideos.map(l => tx.objectStore('themeVideos').add(l)),
      ...memos.map(m => tx.objectStore('memos').add(m)), ...notes.map(n => tx.objectStore('notes').add({ ...n, rev: revOf(n) })),
      ...checked.images.map(i => tx.objectStore('images').add({ ...i, savedAt: now.toISOString(), backedUp: false })),
    ]);
  });
  return countsOf(checked);
}
