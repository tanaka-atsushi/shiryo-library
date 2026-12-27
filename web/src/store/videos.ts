import type { Video, VideoMeta, VideoStatus } from '../../../shared/types.ts';
import { reorderWithin } from '../../../shared/order.ts';
import { ApiError } from '../errors.ts';
import { add, write, type LibraryDb, type MetaRow, type ThemeVideoRow, type Tx, type VideoRow } from './db.ts';

export const META_MAX_DAYS = 30;
export const metaCutoff = (now: Date, days = META_MAX_DAYS) =>
  new Date(now.getTime() - days * 86_400_000).toISOString();

export type VideoFilter = { themeId?: number | 'none'; status?: VideoStatus; tag?: string };
type Times = (number | null)[];

function toVideo({ position: _, ...v }: VideoRow, meta: MetaRow | undefined, themeIds: number[], times: Times, cutoff: string): Video {
  const { videoId: _id, ...fresh } = meta && meta.fetchedAt > cutoff ? meta : { videoId: 0 };
  return {
    ...v, meta: 'title' in fresh ? fresh : null, themeIds: themeIds.sort((a, b) => a - b),
    memoTimes: times.filter(t => t !== null).sort((a, b) => a - b), memoCount: times.length,
  };
}
const group = <T, V>(rows: T[], key: (r: T) => number, value: (r: T) => V) => {
  const map = new Map<number, V[]>();
  for (const r of rows) map.get(key(r))?.push(value(r)) ?? map.set(key(r), [value(r)]);
  return map;
};
const byPosition = (a: ThemeVideoRow, b: ThemeVideoRow) => a.position - b.position || a.videoId - b.videoId;
/** 1つのテーマに属する行の範囲 */
export const ofTheme = (themeId: number) => IDBKeyRange.bound([themeId], [themeId, []]);
export const themeRows = async (tx: Tx, themeId: number) => (await tx.objectStore('themeVideos').getAll(ofTheme(themeId))).sort(byPosition);

/** テーマの中の順番だけを読む。すべての動画を読むより、ずっと速い */
export const themeOrder = async (db: LibraryDb, themeId: number): Promise<number[]> =>
  (await db.getAll('themeVideos', ofTheme(themeId))).sort(byPosition).map(l => l.videoId);

export async function listVideos(db: LibraryDb, now: Date, filter: VideoFilter = {}): Promise<Video[]> {
  const tx = db.transaction(['videos', 'meta', 'themeVideos', 'memos']);
  const [rows, metas, links, memos] = await Promise.all([
    tx.objectStore('videos').getAll(), tx.objectStore('meta').getAll(),
    tx.objectStore('themeVideos').getAll(), tx.objectStore('memos').getAll(),
  ]);
  const meta = new Map(metas.map(m => [m.videoId, m]));
  const themeIds = group(links, l => l.videoId, l => l.themeId);
  const times = group(memos, m => m.videoId, m => m.timeSec);

  const { themeId, status, tag } = filter;
  let found = rows.sort((a, b) => a.position - b.position || b.id - a.id);
  if (themeId === 'none') found = found.filter(v => !themeIds.has(v.id));
  else if (themeId !== undefined) {
    const byId = new Map(rows.map(v => [v.id, v]));
    found = links.filter(l => l.themeId === themeId).sort(byPosition).flatMap(l => byId.get(l.videoId) ?? []);
  }
  if (status) found = found.filter(v => v.status === status);
  if (tag) found = found.filter(v => v.tags.includes(tag));
  const cutoff = metaCutoff(now);
  return found.map(v => toVideo(v, meta.get(v.id), themeIds.get(v.id) ?? [], times.get(v.id) ?? [], cutoff));
}

export async function getVideo(db: LibraryDb | Tx, id: number, now: Date): Promise<Video | null> {
  const tx = 'objectStore' in db ? db : db.transaction(['videos', 'meta', 'themeVideos', 'memos']) as unknown as Tx;
  const [row, meta, links, memos] = await Promise.all([
    tx.objectStore('videos').get(id), tx.objectStore('meta').get(id),
    tx.objectStore('themeVideos').index('videoId').getAll(id), tx.objectStore('memos').index('videoId').getAll(id),
  ]);
  return row ? toVideo(row, meta, links.map(l => l.themeId), memos.map(m => m.timeSec), metaCutoff(now)) : null;
}

/** 動画があることを、書き込む取引の中で確かめる。別の画面で消された動画へ書き足さないため */
export async function needVideo(tx: Tx, id: number): Promise<VideoRow> {
  const row = await tx.objectStore('videos').get(id);
  if (!row) throw new ApiError('notFound', '動画が見つかりません');
  return row;
}

export function insertVideo(db: LibraryDb | Tx, v: { youtubeId: string; sourceUrl: string }, now: Date) {
  return write(db, async tx => {
    const videos = tx.objectStore('videos');
    const known = await videos.index('youtubeId').getKey(v.youtubeId);
    if (known !== undefined) return { id: known, created: false };
    const first = await videos.index('position').openKeyCursor();
    const id = await add(tx, 'videos', {
      ...v, customName: null, status: 'unwatched', positionSec: 0, unavailable: false, createdAt: now.toISOString(),
      position: first ? first.key - 1 : 0, tags: [], hasNote: false,
    });
    return { id, created: true };
  });
}

/** 動画がなければ何もしない */
const change = async (tx: Tx, id: number, patch: (v: VideoRow) => Partial<VideoRow>): Promise<boolean> => {
  const row = await tx.objectStore('videos').get(id);
  if (row) await tx.objectStore('videos').put({ ...row, ...patch(row) });
  return !!row;
};

export const putMeta = (db: LibraryDb | Tx, id: number, m: VideoMeta) => write(db, async tx => {
  if (await change(tx, id, () => ({ unavailable: false }))) await tx.objectStore('meta').put({ ...m, videoId: id });
});

export const markUnavailable = (db: LibraryDb | Tx, id: number) => write(db, async tx => {
  await tx.objectStore('meta').delete(id);
  await change(tx, id, () => ({ unavailable: true }));
});

export const updateVideo = (
  db: LibraryDb | Tx, id: number, patch: Partial<Pick<Video, 'customName' | 'status' | 'positionSec'>>,
) => write(db, async tx => {
  const row = await needVideo(tx, id);
  if (patch.customName !== undefined) row.customName = patch.customName?.trim() || null;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.positionSec !== undefined) row.positionSec = patch.positionSec;
  await tx.objectStore('videos').put(row);
});

/** 「すべての動画」と「未整理」で使う全体の順番を変える */
export const reorderVideos = (db: LibraryDb | Tx, ids: number[]) => write(db, async tx => {
  const store = tx.objectStore('videos');
  const rows = (await store.getAll()).sort((a, b) => a.position - b.position || b.id - a.id);
  const byId = new Map(rows.map(v => [v.id, v]));
  await Promise.all(reorderWithin(rows.map(v => v.id), ids).map(async (id, position) => {
    const row = byId.get(id)!;
    if (row.position !== position) await store.put({ ...row, position });
  }));
});

export const deleteVideo = (db: LibraryDb | Tx, id: number) => write(db, async tx => {
  const [links, memos] = [tx.objectStore('themeVideos'), tx.objectStore('memos')];
  const [linkKeys, memoKeys] = await Promise.all([links.index('videoId').getAllKeys(id), memos.index('videoId').getAllKeys(id)]);
  await Promise.all([
    tx.objectStore('videos').delete(id), tx.objectStore('meta').delete(id), tx.objectStore('notes').delete(id),
    ...linkKeys.map(k => links.delete(k)), ...memoKeys.map(k => memos.delete(k)),
  ]);
});

const MAX_TAGS = 100;
/** すでに多すぎる動画でも、減らすことはできるようにする */
function cleanTags(tags: string[], old: string[]): string[] {
  const next = [...new Set(tags.map(t => t.trim()).filter(Boolean))].sort();
  if (next.length > MAX_TAGS && next.length > old.length) throw new ApiError('invalid', `1本の動画に付けられるタグは、${MAX_TAGS}個までです`);
  return next;
}
export const setTags = (db: LibraryDb | Tx, id: number, tags: string[]) =>
  write(db, tx => change(tx, id, v => ({ tags: cleanTags(tags, v.tags) })));
export const addTags = (db: LibraryDb | Tx, ids: number[], tags: string[]) => write(db, async tx => {
  for (const id of ids) await change(tx, id, v => ({ tags: cleanTags([...v.tags, ...tags], v.tags) }));
});
