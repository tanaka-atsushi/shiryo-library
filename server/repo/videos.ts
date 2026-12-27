import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Video, VideoMeta, VideoStatus } from '../../shared/types.ts';
import { reorderWithin } from '../../shared/order.ts';
import { transaction } from '../db.ts';

export const META_MAX_DAYS = 30;
export const metaCutoff = (now: Date, days = META_MAX_DAYS) =>
  new Date(now.getTime() - days * 86_400_000).toISOString();

export type VideoFilter = { themeId?: number | 'none'; status?: VideoStatus; tag?: string };

type Row = {
  id: number; youtube_id: string; source_url: string; custom_name: string | null; status: VideoStatus;
  position_sec: number; unavailable: number; created_at: string; title: string | null; thumbnail_url: string;
  duration_sec: number | null; published_at: string; channel_title: string; embeddable: number; fetched_at: string;
  theme_ids: string; tags: string; memo_times: string; memo_count: number; has_note: number;
};

const SELECT = `
SELECT v.*, m.title, m.thumbnail_url, m.duration_sec, m.published_at, m.channel_title, m.embeddable, m.fetched_at,
  (SELECT json_group_array(theme_id) FROM (SELECT theme_id FROM theme_videos WHERE video_id = v.id ORDER BY theme_id)) AS theme_ids,
  (SELECT json_group_array(name) FROM (SELECT t.name FROM video_tags vt JOIN tags t ON t.id = vt.tag_id WHERE vt.video_id = v.id ORDER BY t.name)) AS tags,
  (SELECT json_group_array(time_sec) FROM (SELECT time_sec FROM memos WHERE video_id = v.id AND time_sec IS NOT NULL ORDER BY time_sec)) AS memo_times,
  (SELECT count(*) FROM memos WHERE video_id = v.id) AS memo_count,
  EXISTS (SELECT 1 FROM notes n, json_each(n.blocks) b WHERE n.video_id = v.id
    AND (b.value ->> 'kind' = 'image' OR trim(b.value ->> 'text') <> '')) AS has_note
FROM videos v LEFT JOIN video_meta m ON m.video_id = v.id AND m.fetched_at > ?`;

function toVideo(r: Row): Video {
  return {
    id: r.id, youtubeId: r.youtube_id, sourceUrl: r.source_url, customName: r.custom_name, status: r.status,
    positionSec: r.position_sec, unavailable: !!r.unavailable, createdAt: r.created_at,
    meta: r.title === null ? null : {
      title: r.title, thumbnailUrl: r.thumbnail_url, durationSec: r.duration_sec, publishedAt: r.published_at,
      channelTitle: r.channel_title, embeddable: !!r.embeddable, fetchedAt: r.fetched_at,
    },
    themeIds: JSON.parse(r.theme_ids), tags: JSON.parse(r.tags), memoTimes: JSON.parse(r.memo_times),
    memoCount: r.memo_count, hasNote: !!r.has_note,
  };
}

export function listVideos(db: DatabaseSync, now: Date, filter: VideoFilter = {}): Video[] {
  const where: string[] = [];
  const args: SQLInputValue[] = [metaCutoff(now)];
  let join = '';
  let order = 'v.position, v.id DESC';
  if (filter.themeId === 'none') {
    where.push('NOT EXISTS (SELECT 1 FROM theme_videos WHERE video_id = v.id)');
  } else if (filter.themeId !== undefined) {
    join = ' JOIN theme_videos o ON o.video_id = v.id AND o.theme_id = ?';
    args.push(filter.themeId);
    order = 'o.position, v.id';
  }
  if (filter.status) { where.push('v.status = ?'); args.push(filter.status); }
  if (filter.tag) {
    where.push('EXISTS (SELECT 1 FROM video_tags vt JOIN tags t ON t.id = vt.tag_id WHERE vt.video_id = v.id AND t.name = ?)');
    args.push(filter.tag);
  }
  const sql = `${SELECT}${join}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order}`;
  return (db.prepare(sql).all(...args) as unknown as Row[]).map(toVideo);
}

export function getVideo(db: DatabaseSync, id: number, now: Date): Video | null {
  const row = db.prepare(`${SELECT} WHERE v.id = ?`).get(metaCutoff(now), id) as unknown as Row | undefined;
  return row ? toVideo(row) : null;
}

export function insertVideo(db: DatabaseSync, v: { youtubeId: string; sourceUrl: string }, now: Date) {
  const added = db.prepare(`INSERT INTO videos (youtube_id, source_url, created_at, position)
    SELECT ?, ?, ?, coalesce(min(position) - 1, 0) FROM videos WHERE true ON CONFLICT DO NOTHING`)
    .run(v.youtubeId, v.sourceUrl, now.toISOString());
  const { id } = db.prepare('SELECT id FROM videos WHERE youtube_id = ?').get(v.youtubeId) as { id: number };
  return { id, created: Number(added.changes) > 0 };
}

export function putMeta(db: DatabaseSync, id: number, m: VideoMeta) {
  transaction(db, () => {
    db.prepare('INSERT OR REPLACE INTO video_meta VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, m.title, m.thumbnailUrl, m.durationSec, m.publishedAt, m.channelTitle, m.embeddable ? 1 : 0, m.fetchedAt);
    db.prepare('UPDATE videos SET unavailable = 0 WHERE id = ?').run(id);
  });
}

export function markUnavailable(db: DatabaseSync, id: number) {
  transaction(db, () => {
    db.prepare('DELETE FROM video_meta WHERE video_id = ?').run(id);
    db.prepare('UPDATE videos SET unavailable = 1 WHERE id = ?').run(id);
  });
}

export function updateVideo(
  db: DatabaseSync, id: number, patch: Partial<Pick<Video, 'customName' | 'status' | 'positionSec'>>,
) {
  transaction(db, () => {
    if (patch.customName !== undefined) db.prepare('UPDATE videos SET custom_name = ? WHERE id = ?').run(patch.customName?.trim() || null, id);
    if (patch.status !== undefined) db.prepare('UPDATE videos SET status = ? WHERE id = ?').run(patch.status, id);
    if (patch.positionSec !== undefined) db.prepare('UPDATE videos SET position_sec = ? WHERE id = ?').run(patch.positionSec, id);
  });
}

/** 「すべての動画」と「未整理」で使う全体の順番を変える */
export function reorderVideos(db: DatabaseSync, ids: number[]) {
  transaction(db, () => {
    const current = (db.prepare('SELECT id FROM videos ORDER BY position, id DESC').all() as { id: number }[]).map(r => r.id);
    const set = db.prepare('UPDATE videos SET position = ? WHERE id = ?');
    reorderWithin(current, ids).forEach((id, i) => set.run(i, id));
  });
}

export function deleteVideo(db: DatabaseSync, id: number) {
  transaction(db, () => {
    db.prepare('DELETE FROM videos WHERE id = ?').run(id);
    dropUnusedTags(db);
  });
}

export function setTags(db: DatabaseSync, id: number, tags: string[]) {
  transaction(db, () => {
    db.prepare('DELETE FROM video_tags WHERE video_id = ?').run(id);
    addTags(db, [id], tags);
    dropUnusedTags(db);
  });
}

export function addTags(db: DatabaseSync, ids: number[], tags: string[]) {
  transaction(db, () => {
    for (const name of new Set(tags.map(t => t.trim()).filter(Boolean))) {
      db.prepare('INSERT INTO tags (name) VALUES (?) ON CONFLICT DO NOTHING').run(name);
      for (const id of ids) {
        db.prepare('INSERT INTO video_tags SELECT ?, id FROM tags WHERE name = ? ON CONFLICT DO NOTHING').run(id, name);
      }
    }
  });
}

const dropUnusedTags = (db: DatabaseSync) =>
  db.exec('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM video_tags)');
