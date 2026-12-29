import { filesIn, fromBlocks } from '../shared/noteDoc.ts';
import type { Memo, Note } from '../shared/types.ts';
import { ApiError } from '../errors.ts';
import type { LibraryDb, ThemeRow, ThemeVideoRow, VideoRow } from '../store/db.ts';
import * as read from '../store/input.ts';

/** 1: ノートに書式を付けられなかった頃の形。今も読める */
const FORMAT = 2;
/** 自分のデータだけ。YouTubeから得たこと（題名、見られるかどうか）は入れず、戻した後に取り直す */
export type Backup = {
  formatVersion: typeof FORMAT; exportedAt: string;
  videos: Omit<VideoRow, 'unavailable' | 'hasNote'>[]; themes: ThemeRow[]; themeVideos: ThemeVideoRow[]; memos: Memo[]; notes: Note[];
};

export async function readAll(db: LibraryDb, now: Date): Promise<Backup> {
  const tx = db.transaction(['videos', 'themes', 'themeVideos', 'memos', 'notes']);
  const [videos, themes, themeVideos, memos, notes] = await Promise.all([
    tx.objectStore('videos').getAll(), tx.objectStore('themes').getAll(), tx.objectStore('themeVideos').getAll(),
    tx.objectStore('memos').getAll(), tx.objectStore('notes').getAll(),
  ]);
  return {
    formatVersion: FORMAT, exportedAt: now.toISOString(),
    videos: videos.map(({ unavailable: _, hasNote: _h, ...v }) => v), themes, themeVideos, memos, notes,
  };
}
export const isEmpty = (b: Backup) => !b.videos.length && !b.themes.length;
export const imagesOf = (b: Backup) => new Set(b.notes.flatMap(n => [...filesIn(n.doc)]));

type Row = Record<string, unknown>;
const need = (ok: unknown) => { if (!ok) throw new Error(); };
const int = (v: unknown): number => { need(Number.isSafeInteger(v)); return v as number; };
const id = (v: unknown): number => { need(int(v) > 0); return v as number; };
const date = (v: unknown): string => { need(typeof v === 'string' && !Number.isNaN(Date.parse(v))); return v as string; };
const rows = <T>(v: unknown, one: (r: Row) => T): T[] => { need(Array.isArray(v)); return (v as Row[]).map(one); };
/** 重なりがないことを確かめ、あるものの一覧を返す */
const unique = <T>(list: T[]): Set<T> => { const s = new Set(list); need(s.size === list.length); return s; };

/** 控えの中身を1つずつ確かめる。少しでもおかしければ、すべて断る */
export function parseBackup(text: string): Backup {
  let d: Row;
  try { d = JSON.parse(text); } catch { d = {}; }
  if (Number(d?.formatVersion) > FORMAT) throw new ApiError('invalid', 'この控えは、このアドオンより新しい版で作られています。アドオンを新しくしてください');
  try {
    need(d.formatVersion === 1 || d.formatVersion === FORMAT);
    const doc = (n: Row) => d.formatVersion === 1 ? fromBlocks(read.oldBlocks(n.blocks)) : read.doc(n.doc);
    const b: Backup = {
      formatVersion: FORMAT, exportedAt: date(d.exportedAt),
      videos: rows(d.videos, v => {
        need(/^[\w-]{11}$/.test(String(v.youtubeId)));
        return {
          id: id(v.id), youtubeId: v.youtubeId as string, sourceUrl: read.text(v.sourceUrl, 'URL', 2000),
          status: read.status(v.status), positionSec: read.seconds(v.positionSec),
          ...v.captions !== undefined && { captions: read.captions(v.captions) },
          createdAt: date(v.createdAt), position: int(v.position), tags: read.texts(v.tags, 'タグ'),
        };
      }),
      themes: rows(d.themes, t => ({ id: id(t.id), name: read.text(t.name, 'テーマの名前', 100), parentId: read.orNull(t.parentId, id), position: int(t.position) })),
      themeVideos: rows(d.themeVideos, l => ({ themeId: id(l.themeId), videoId: id(l.videoId), position: int(l.position) })),
      memos: rows(d.memos, m => ({
        id: id(m.id), videoId: id(m.videoId), timeSec: read.timeSec(m.timeSec), body: read.memoBody(m.body), createdAt: date(m.createdAt), updatedAt: date(m.updatedAt),
      })),
      notes: rows(d.notes, n => ({ videoId: id(n.videoId), rev: read.rev(n.rev), doc: doc(n), updatedAt: date(n.updatedAt) })),
    };
    const videos = unique(b.videos.map(v => v.id)), themes = unique(b.themes.map(t => t.id));
    const top = new Set(b.themes.filter(t => t.parentId === null).map(t => t.id));
    unique(b.videos.map(v => v.youtubeId)); unique(b.memos.map(m => m.id)); unique(b.notes.map(n => n.videoId));
    unique(b.themeVideos.map(l => `${l.themeId}-${l.videoId}`));
    need(b.themes.every(t => t.parentId === null || top.has(t.parentId)));
    need(b.themeVideos.every(l => themes.has(l.themeId) && videos.has(l.videoId)));
    need([...b.memos, ...b.notes].every(x => videos.has(x.videoId)));
    return b;
  } catch {
    throw new ApiError('invalid', 'この控えは壊れています。別の日の控えを選んでください');
  }
}
