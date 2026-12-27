import { ApiError } from '../errors.ts';
import { write, type LibraryDb } from '../store/db.ts';
import { TYPES, detectImage } from '../store/images.ts';
import { imagesOf, parseBackup, type Backup } from './format.ts';

export type Checked = { backup: Backup; images: { file: string; blob: Blob }[]; missingImages: string[] };
export type Counts = { videos: number; themes: number; memos: number; notes: number; images: number };
export const countsOf = ({ backup: b, images }: Checked): Counts =>
  ({ videos: b.videos.length, themes: b.themes.length, memos: b.memos.length, notes: b.notes.length, images: images.length });

/** 選んだフォルダの中の控えを、新しい順に */
export const backupsIn = (files: File[]): File[] => files.filter(f => /^data-\d{4}-\d\d-\d\d-[a-z0-9]{4}\.json$/.test(f.name))
  .sort((a, b) => b.name.slice(5, 15).localeCompare(a.name.slice(5, 15)) || b.lastModified - a.lastModified);

/** 戻す前に、すべてのファイルを読んで確かめる */
export async function checkBackup(files: File[], data: File): Promise<Checked> {
  const backup = parseBackup(await data.text());
  const byName = new Map(files.map(f => [f.name, f]));
  const images: Checked['images'] = [], missingImages: string[] = [];
  for (const file of imagesOf(backup)) {
    const found = byName.get(file);
    if (!found) { missingImages.push(file); continue; }
    const bytes = await found.arrayBuffer();
    const kind = detectImage(new Uint8Array(bytes));
    if (!kind) throw new ApiError('invalid', `控えの中の ${file} は画像ではありません。別の場所に写した控えがあれば、そちらを選んでください`);
    images.push({ file, blob: new Blob([bytes], { type: TYPES[kind] }) });
  }
  return { backup, images, missingImages };
}

/** 今の内容をすべて置き換える。途中で失敗したら、何も変えない */
export async function restore(db: LibraryDb, checked: Checked, now: Date): Promise<Counts> {
  const { videos, themes, themeVideos, memos, notes } = checked.backup;
  const written = new Set(notes.filter(n => n.blocks.some(b => b.kind === 'image' || b.text.trim() !== '')).map(n => n.videoId));
  await write(db, async tx => {
    for (const name of ['videos', 'meta', 'themes', 'themeVideos', 'memos', 'notes', 'images'] as const) await tx.objectStore(name).clear();
    // 次の控えを新しい名前で書くため、印を捨てる。同じ名前だと、戻す直前の控えを上書きする
    const state = tx.objectStore('state');
    const { mark: _, hash: _h, ...rest } = await state.get('backup') as Record<string, unknown> | undefined ?? {};
    await state.put(rest, 'backup');
    await Promise.all([
      ...videos.map(v => tx.objectStore('videos').add({ ...v, unavailable: false, hasNote: written.has(v.id) })),
      ...themes.map(t => tx.objectStore('themes').add(t)), ...themeVideos.map(l => tx.objectStore('themeVideos').add(l)),
      ...memos.map(m => tx.objectStore('memos').add(m)), ...notes.map(n => tx.objectStore('notes').add(n)),
      ...checked.images.map(i => tx.objectStore('images').add({ ...i, savedAt: now.toISOString(), backedUp: false })),
    ]);
  });
  return countsOf(checked);
}
