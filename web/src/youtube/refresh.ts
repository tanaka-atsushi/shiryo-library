import type { StopReason } from '../../../shared/types.ts';
import { write, type LibraryDb } from '../store/db.ts';
import { markUnavailable, metaCutoff, putMeta } from '../store/videos.ts';
import { YouTubeError, type YouTubeClient } from './client.ts';

type Deps = { db: LibraryDb; yt: YouTubeClient | null; now: () => Date };
type Target = { id: number; youtubeId: string };
const REFRESH_AFTER_DAYS = 25;

/** 30日を過ぎたYouTubeの情報を消し、消した件数を返す */
export async function purgeExpired(db: LibraryDb, now: Date): Promise<number> {
  const cutoff = metaCutoff(now);
  const old = (await db.getAll('meta')).filter(m => m.fetchedAt <= cutoff);
  if (!old.length) return 0;
  return write(db, async tx => {
    let n = 0;
    for (const { videoId } of old) {
      const m = await tx.objectStore('meta').get(videoId); // 調べた後に、ほかの画面が取り直しているかもしれない
      if (m && m.fetchedAt <= cutoff) { await tx.objectStore('meta').delete(videoId); n++; }
    }
    return n;
  });
}

/** 期限の近い情報を取り直す。裏の処理と画面が重なっても、同時には1つだけ動く */
export async function refreshDue(deps: Deps): Promise<{ updated: number; unavailable: number; stopped: StopReason | null }> {
  const total = { updated: 0, unavailable: 0, stopped: null as StopReason | null };
  await navigator.locks.request('library-refresh', { ifAvailable: true }, async lock => {
    if (!lock) return;
    const { db, now } = deps;
    await purgeExpired(db, now());
    const cutoff = metaCutoff(now(), REFRESH_AFTER_DAYS);
    const tx = db.transaction(['videos', 'meta']);
    const [videos, metas] = await Promise.all([tx.objectStore('videos').getAll(), tx.objectStore('meta').getAll()]);
    const fetched = new Map(metas.map(m => [m.videoId, m.fetchedAt]));
    const age = (v: Target) => fetched.get(v.id) ?? '';
    const due = videos.filter(v => !v.unavailable && age(v) <= cutoff).sort((a, b) => age(a) < age(b) ? -1 : 1);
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
  });
  return total;
}

/** 失敗したときはYouTubeErrorを投げ、何も変えない */
export async function refreshVideos({ db, yt, now }: Deps, targets: Target[]) {
  if (!yt) throw new YouTubeError('key');
  const metas = await yt.videos(targets.map(t => t.youtubeId));
  const fetchedAt = now().toISOString();
  let updated = 0;
  await write(db, async tx => {
    for (const t of targets) {
      const meta = metas.get(t.youtubeId);
      if (meta) { await putMeta(tx, t.id, { ...meta, fetchedAt }); updated++; } else await markUnavailable(tx, t.id);
    }
  });
  return { updated, unavailable: targets.length - updated };
}
