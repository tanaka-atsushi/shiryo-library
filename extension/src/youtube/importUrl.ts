import type { ImportResult, StopReason } from '../shared/types.ts';
import { ApiError } from '../errors.ts';
import { write, type LibraryDb } from '../store/db.ts';
import { addToTheme, listThemes } from '../store/themes.ts';
import { insertVideo, putMeta } from '../store/videos.ts';
import { YouTubeError, nextQuotaReset, type FetchedMeta, type YouTubeClient } from './client.ts';
import { parseYouTubeUrl } from './parseUrl.ts';

const UNSUPPORTED = {
  channel: 'チャンネルの登録は次の段階で対応します。動画かプレイリストのURLを入れてください',
  private: '「後で見る」は読み取れません。通常のプレイリストへ移してください。高く評価した動画は「自分のプレイリスト」から選べます',
  invalid: 'YouTubeの動画かプレイリストのURLを入れてください',
};

type Deps = { db: LibraryDb; yt: YouTubeClient | null; now: () => Date };

export async function importUrl(
  deps: Deps,
  req: { url: string; themeId: number | null; choose?: 'video' | 'playlist' },
): Promise<ImportResult | { needsChoice: true }> {
  const parsed = parseYouTubeUrl(req.url);
  if (parsed.kind === 'unsupported') throw new ApiError(parsed.reason, UNSUPPORTED[parsed.reason]);
  if (parsed.kind === 'both' && !req.choose) return { needsChoice: true };
  return collect(deps, req.themeId, async (client, savePage) => {
    if (parsed.kind === 'video' || (parsed.kind === 'both' && req.choose === 'video')) return savePage([parsed.videoId]);
    let next: string | undefined;
    do {
      const page = await client.playlistPage(parsed.playlistId, next);
      await savePage(page.videoIds);
      next = page.next;
    } while (next);
  });
}

/** 選んだ動画を、並び順のまま取り込む */
export const importVideos = (deps: Deps, req: { youtubeIds: string[]; themeId: number | null }): Promise<ImportResult> =>
  collect(deps, req.themeId, async (_, savePage) => {
    for (let i = 0; i < req.youtubeIds.length; i += 50) await savePage(req.youtubeIds.slice(i, i + 50));
  });

/** feedが渡す動画を保存し、件数を数える。途中で止まっても、保存した分は残す */
async function collect(
  deps: Deps, themeId: number | null, feed: (client: YouTubeClient, savePage: (ids: string[]) => Promise<void>) => Promise<void>,
): Promise<ImportResult> {
  const { db, yt } = deps;
  if (themeId !== null && !(await listThemes(db)).some(t => t.id === themeId)) {
    throw new ApiError('notFound', 'テーマが見つかりません');
  }

  const result: ImportResult = { added: 0, existing: 0, unavailable: 0, videoIds: [], stopped: null };
  const stop = (reason: StopReason): ImportResult => ({
    ...result, stopped: { reason, ...(reason === 'quota' && { resetAt: nextQuotaReset(deps.now()).toISOString() }) },
  });
  if (!yt) return stop('login');
  const client = yt;
  const seen = new Set<string>();

  async function savePage(pageIds: string[]) {
    const ids = [...new Set(pageIds)].filter(id => !seen.has(id));
    ids.forEach(id => seen.add(id));
    const known = await Promise.all(ids.map(id => db.getKeyFromIndex('videos', 'youtubeId', id)));
    const fresh = ids.filter((_, i) => known[i] === undefined);
    const metas = fresh.length ? await client.videos(fresh) : new Map<string, FetchedMeta>();
    const now = deps.now();
    // 決まった分だけを数えるため、件数は取引が終わってから足す
    const done = await write(db, async tx => {
      const [saved, count] = [[] as number[], { added: 0, existing: 0, unavailable: 0 }];
      for (const youtubeId of ids) {
        const meta = metas.get(youtubeId);
        if (!meta && fresh.includes(youtubeId)) { count.unavailable++; continue; }
        const { id, created } = await insertVideo(tx, { youtubeId, sourceUrl: `https://www.youtube.com/watch?v=${youtubeId}` }, now);
        if (meta) await putMeta(tx, id, { ...meta, fetchedAt: now.toISOString() });
        if (created) count.added++; else count.existing++;
        saved.push(id);
      }
      if (themeId !== null) await addToTheme(tx, themeId, saved);
      return { saved, count };
    });
    for (const k of ['added', 'existing', 'unavailable'] as const) result[k] += done.count[k];
    result.videoIds.push(...done.saved);
  }

  try {
    await feed(client, savePage);
  } catch (e) {
    if (e instanceof YouTubeError) return stop(e.reason);
    throw e;
  }
  return result;
}
