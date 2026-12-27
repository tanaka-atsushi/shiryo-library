import type { DatabaseSync } from 'node:sqlite';
import type { ImportResult, StopReason } from '../shared/types.ts';
import { transaction } from './db.ts';
import { UserError } from './errors.ts';
import { addToTheme, listThemes } from './repo/themes.ts';
import { insertVideo, putMeta } from './repo/videos.ts';
import { YouTubeError, nextQuotaReset, type YouTubeClient } from './youtube/client.ts';
import { parseYouTubeUrl } from './youtube/parseUrl.ts';

const UNSUPPORTED = {
  channel: 'チャンネルの登録は次の段階で対応します。動画かプレイリストのURLを入れてください',
  private: '「後で見る」や高評価の一覧は読み取れません。通常のプレイリストへ移してから、そのURLを入れてください',
  invalid: 'YouTubeの動画かプレイリストのURLを入れてください',
};

export async function importUrl(
  deps: { db: DatabaseSync; yt: YouTubeClient | null; now: () => Date },
  req: { url: string; themeId: number | null; choose?: 'video' | 'playlist' },
): Promise<ImportResult | { needsChoice: true }> {
  const { db, yt } = deps;
  const parsed = parseYouTubeUrl(req.url);
  if (parsed.kind === 'unsupported') throw new UserError(UNSUPPORTED[parsed.reason], parsed.reason);
  if (parsed.kind === 'both' && !req.choose) return { needsChoice: true };
  if (req.themeId !== null && !listThemes(db).some(t => t.id === req.themeId)) {
    throw new UserError('テーマが見つかりません', 'notFound', 404);
  }

  const result: ImportResult = { added: 0, existing: 0, unavailable: 0, videoIds: [], stopped: null };
  const stop = (reason: StopReason): ImportResult => ({
    ...result, stopped: { reason, ...(reason === 'quota' && { resetAt: nextQuotaReset(deps.now()).toISOString() }) },
  });
  if (!yt) return stop('key');
  const client = yt;
  const seen = new Set<string>();

  async function savePage(pageIds: string[]) {
    const ids = [...new Set(pageIds)].filter(id => !seen.has(id));
    ids.forEach(id => seen.add(id));
    const known = db.prepare('SELECT 1 FROM videos WHERE youtube_id = ?');
    const fresh = ids.filter(id => !known.get(id));
    const metas = fresh.length ? await client.videos(fresh) : new Map();
    const now = deps.now();
    transaction(db, () => {
      const saved: number[] = [];
      for (const youtubeId of ids) {
        const meta = metas.get(youtubeId);
        if (!meta && fresh.includes(youtubeId)) { result.unavailable++; continue; }
        const { id, created } = insertVideo(db, { youtubeId, sourceUrl: `https://www.youtube.com/watch?v=${youtubeId}` }, now);
        if (meta) putMeta(db, id, { ...meta, fetchedAt: now.toISOString() });
        if (created) result.added++; else result.existing++;
        saved.push(id);
      }
      if (req.themeId !== null) addToTheme(db, req.themeId, saved);
      result.videoIds.push(...saved);
    });
  }

  try {
    if (parsed.kind === 'video' || (parsed.kind === 'both' && req.choose === 'video')) {
      await savePage([parsed.videoId]);
    } else {
      let next: string | undefined;
      do {
        const page = await client.playlistPage(parsed.playlistId, next);
        await savePage(page.videoIds);
        next = page.next;
      } while (next);
    }
  } catch (e) {
    if (e instanceof YouTubeError) return stop(e.reason);
    throw e;
  }
  return result;
}
