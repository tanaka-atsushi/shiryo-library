import type { DatabaseSync } from 'node:sqlite';
import type { Theme } from '../../shared/types.ts';
import { transaction } from '../db.ts';
import { UserError } from '../errors.ts';

export function listThemes(db: DatabaseSync): Theme[] {
  return db.prepare(`SELECT id, name, parent_id AS parentId, position,
    (SELECT count(*) FROM theme_videos WHERE theme_id = themes.id) AS videoCount
    FROM themes ORDER BY position, id`).all() as unknown as Theme[];
}

const find = (db: DatabaseSync, id: number) => {
  const theme = listThemes(db).find(t => t.id === id);
  if (!theme) throw new UserError('テーマが見つかりません', 'notFound', 404);
  return theme;
};
const cleanName = (name: string) => {
  if (!name.trim()) throw new UserError('テーマの名前を入れてください');
  return name.trim();
};
function checkParent(db: DatabaseSync, parentId: number | null, self?: number) {
  if (parentId === null) return;
  const hasChildren = self !== undefined && listThemes(db).some(t => t.parentId === self);
  if (parentId === self || hasChildren || find(db, parentId).parentId !== null) {
    throw new UserError('テーマは2階層までです');
  }
}

export function createTheme(db: DatabaseSync, name: string, parentId: number | null): Theme {
  const clean = cleanName(name);
  checkParent(db, parentId);
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO themes (name, parent_id, position) SELECT ?, ?, coalesce(max(position) + 1, 0) FROM themes',
  ).run(clean, parentId);
  return find(db, Number(lastInsertRowid));
}

export function updateTheme(db: DatabaseSync, id: number, patch: { name?: string; parentId?: number | null }): Theme {
  const now = find(db, id);
  const name = patch.name === undefined ? now.name : cleanName(patch.name);
  const parentId = patch.parentId === undefined ? now.parentId : patch.parentId;
  checkParent(db, parentId, parentId === now.parentId ? undefined : id);
  db.prepare('UPDATE themes SET name = ?, parent_id = ? WHERE id = ?').run(name, parentId, id);
  return find(db, id);
}

export function deleteTheme(db: DatabaseSync, id: number) {
  db.prepare('DELETE FROM themes WHERE id = ?').run(id);
}

export function addToTheme(db: DatabaseSync, themeId: number, ids: number[]) {
  transaction(db, () => {
    find(db, themeId);
    const add = db.prepare(`INSERT INTO theme_videos (theme_id, video_id, position)
      SELECT ?, ?, coalesce(max(position) + 1, 0) FROM theme_videos WHERE theme_id = ? ON CONFLICT DO NOTHING`);
    for (const id of ids) add.run(themeId, id, themeId);
  });
}

export function removeFromTheme(db: DatabaseSync, themeId: number, ids: number[]) {
  transaction(db, () => {
    const del = db.prepare('DELETE FROM theme_videos WHERE theme_id = ? AND video_id = ?');
    for (const id of ids) del.run(themeId, id);
  });
}

/** 指定に漏れた動画は、今の順番のまま末尾に置く */
export function reorderTheme(db: DatabaseSync, themeId: number, ids: number[]) {
  transaction(db, () => {
    const current = (db.prepare('SELECT video_id AS id FROM theme_videos WHERE theme_id = ? ORDER BY position, video_id')
      .all(themeId) as { id: number }[]).map(r => r.id);
    const order = [...ids, ...current.filter(id => !ids.includes(id))];
    const set = db.prepare('UPDATE theme_videos SET position = ? WHERE theme_id = ? AND video_id = ?');
    order.forEach((id, i) => set.run(i, themeId, id));
  });
}
