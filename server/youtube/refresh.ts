import type { DatabaseSync } from 'node:sqlite';
import type { StopReason } from '../../shared/types.ts';
import { transaction } from '../db.ts';
import { markUnavailable, metaCutoff, putMeta } from '../repo/videos.ts';
import { YouTubeError, type YouTubeClient } from './client.ts';

type Deps = { db: DatabaseSync; yt: YouTubeClient | null; now: () => Date };
type Target = { id: number; youtubeId: string };
const REFRESH_AFTER_DAYS = 25;

/** 30日を過ぎたYouTubeの情報を消し、消した件数を返す */
export function purgeExpired(db: DatabaseSync, now: Date): number {
  return Number(db.prepare('DELETE FROM video_meta WHERE fetched_at <= ?').run(metaCutoff(now)).changes);
}

export async function refreshDue(deps: Deps): Promise<{ updated: number; unavailable: number; stopped: StopReason | null }> {
  const { db, now } = deps;
  purgeExpired(db, now());
  const due = db.prepare(`SELECT v.id, v.youtube_id AS youtubeId FROM videos v LEFT JOIN video_meta m ON m.video_id = v.id
    WHERE v.unavailable = 0 AND (m.video_id IS NULL OR m.fetched_at <= ?) ORDER BY m.fetched_at`)
    .all(metaCutoff(now(), REFRESH_AFTER_DAYS)) as unknown as Target[];
  const total = { updated: 0, unavailable: 0, stopped: null as StopReason | null };
  try {
    for (let i = 0; i < due.length; i += 50) {
      const part = await refreshVideos(deps, due.slice(i, i + 50));
      total.updated += part.updated;
      total.unavailable += part.unavailable;
    }
  } catch (e) {
    if (!(e instanceof YouTubeError)) throw e;
    total.stopped = e.reason;
  }
  return total;
}

/** 失敗したときはYouTubeErrorを投げ、何も変えない */
export async function refreshVideos({ db, yt, now }: Deps, targets: Target[]) {
  if (!yt) throw new YouTubeError('key');
  const metas = await yt.videos(targets.map(t => t.youtubeId));
  const fetchedAt = now().toISOString();
  let updated = 0;
  transaction(db, () => {
    for (const t of targets) {
      const meta = metas.get(t.youtubeId);
      if (meta) { putMeta(db, t.id, { ...meta, fetchedAt }); updated++; } else markUnavailable(db, t.id);
    }
  });
  return { updated, unavailable: targets.length - updated };
}

/** すぐに1回、以後は1日1回。スリープ中はタイマーが止まるため、1時間ごとに時計を見て決める */
export function everyDay(task: () => Promise<unknown>): () => void {
  let last = 0;
  const check = () => {
    if (Date.now() - last < 24 * 3_600_000) return;
    last = Date.now();
    task().catch(e => console.error('情報の更新に失敗しました', e));
  };
  check();
  const timer = setInterval(check, 3_600_000);
  return () => clearInterval(timer);
}
