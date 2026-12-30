import type { Theme } from '../shared/types.ts';
import { reorderWithin } from '../shared/order.ts';
import { ApiError } from '../errors.ts';
import { add, write, type LibraryDb, type ThemeRow, type Tx } from './db.ts';
import { ofTheme, themeRows } from './videos.ts';

export async function listThemes(db: LibraryDb): Promise<Theme[]> {
  const tx = db.transaction(['themes', 'themeVideos']);
  const [themes, links] = await Promise.all([tx.objectStore('themes').getAll(), tx.objectStore('themeVideos').getAll()]);
  return themes.sort((a, b) => a.position - b.position || a.id - b.id)
    .map(t => ({ ...t, videoCount: links.filter(l => l.themeId === t.id).length }));
}

async function find(tx: Tx, id: number): Promise<ThemeRow> {
  const theme = await tx.objectStore('themes').get(id);
  if (!theme) throw new ApiError('notFound', 'テーマが見つかりません');
  return theme;
}
const counted = async (tx: Tx, t: ThemeRow): Promise<Theme> => ({ ...t, videoCount: await tx.objectStore('themeVideos').count(ofTheme(t.id)) });
const cleanName = (name: string) => {
  if (!name.trim()) throw new ApiError('invalid', 'テーマの名前を入れてください');
  return name.trim();
};
async function checkParent(tx: Tx, parentId: number | null, self?: number) {
  if (parentId === null) return;
  const hasChildren = self !== undefined && (await tx.objectStore('themes').getAll()).some(t => t.parentId === self);
  if (parentId === self || hasChildren || (await find(tx, parentId)).parentId !== null) {
    throw new ApiError('invalid', 'テーマは2階層までです');
  }
}

export const createTheme = (db: LibraryDb | Tx, name: string, parentId: number | null): Promise<Theme> => write(db, async tx => {
  const row = { name: cleanName(name), parentId };
  await checkParent(tx, parentId);
  const position = Math.max(-1, ...(await tx.objectStore('themes').getAll()).map(t => t.position)) + 1;
  return { ...row, position, id: await add(tx, 'themes', { ...row, position }), videoCount: 0 };
});

export const updateTheme = (db: LibraryDb | Tx, id: number, patch: { name?: string; parentId?: number | null }): Promise<Theme> => write(db, async tx => {
  const now = await find(tx, id);
  const name = patch.name === undefined ? now.name : cleanName(patch.name);
  const parentId = patch.parentId === undefined ? now.parentId : patch.parentId;
  await checkParent(tx, parentId, parentId === now.parentId ? undefined : id);
  const next = { ...now, name, parentId };
  await tx.objectStore('themes').put(next);
  return counted(tx, next);
});

/** 中の動画は消さない。子テーマは最上位へ移る */
export const deleteTheme = (db: LibraryDb | Tx, id: number) => write(db, async tx => {
  const themes = tx.objectStore('themes');
  await tx.objectStore('themeVideos').delete(ofTheme(id));
  for (const t of await themes.getAll()) if (t.parentId === id) await themes.put({ ...t, parentId: null });
  await themes.delete(id);
});

/** parentIdの下へ移し、idsのテーマだけをその並びに入れ替える */
export const moveTheme = (db: LibraryDb | Tx, id: number, parentId: number | null, ids: number[]) => write(db, async tx => {
  await updateTheme(tx, id, { parentId });
  const store = tx.objectStore('themes');
  const rows = (await store.getAll()).sort((a, b) => a.position - b.position || a.id - b.id);
  const byId = new Map(rows.map(t => [t.id, t]));
  await Promise.all(reorderWithin(rows.map(t => t.id), ids).map((id, position) => store.put({ ...byId.get(id)!, position })));
});

export const addToTheme = (db: LibraryDb | Tx, themeId: number, ids: number[]) => write(db, async tx => {
  await find(tx, themeId);
  const rows = await themeRows(tx, themeId);
  const inside = new Set(rows.map(r => r.videoId));
  let position = (rows.at(-1)?.position ?? -1) + 1;
  for (const videoId of new Set(ids)) {
    if (inside.has(videoId) || await tx.objectStore('videos').getKey(videoId) === undefined) continue;
    await tx.objectStore('themeVideos').add({ themeId, videoId, position: position++ });
  }
});

export const removeFromTheme = (db: LibraryDb | Tx, themeId: number, ids: number[]) => write(db, async tx => {
  await Promise.all(ids.map(id => tx.objectStore('themeVideos').delete([themeId, id])));
});

export const reorderTheme = (db: LibraryDb | Tx, themeId: number, ids: number[]) => write(db, async tx => {
  const current = (await themeRows(tx, themeId)).map(r => r.videoId);
  await Promise.all(reorderWithin(current, ids).map((videoId, position) => tx.objectStore('themeVideos').put({ themeId, videoId, position })));
});
