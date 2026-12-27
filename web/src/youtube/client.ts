import type { StopReason, VideoMeta } from '../../../shared/types.ts';

export type FetchedMeta = Omit<VideoMeta, 'fetchedAt'>;
export type YouTubeClient = {
  videos(ids: string[]): Promise<Map<string, FetchedMeta>>;
  playlistPage(id: string, pageToken?: string): Promise<{ videoIds: string[]; next?: string }>;
};

export class YouTubeError extends Error {
  readonly reason: StopReason;
  constructor(reason: StopReason) {
    super(`YouTube: ${reason}`);
    this.reason = reason;
  }
}

const BY_REASON: Record<string, StopReason> = {
  quotaExceeded: 'quota', dailyLimitExceeded: 'quota',
  keyInvalid: 'key', accessNotConfigured: 'key', keyExpired: 'key', forbidden: 'key', ipRefererBlocked: 'key',
  playlistNotFound: 'notFound', playlistItemsNotAccessible: 'notFound',
};

type ApiVideo = {
  id: string; status?: { embeddable?: boolean }; contentDetails?: { duration?: string };
  snippet: { title: string; channelTitle: string; publishedAt: string; thumbnails?: Record<string, { url: string }> };
};
type ErrorBody = { error?: { message?: string; errors?: { reason?: string }[] } };

export function createYouTubeClient(opts: {
  apiKey: string; baseUrl?: string; fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}): YouTubeClient {
  const base = opts.baseUrl ?? 'https://www.googleapis.com/youtube/v3';
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(method: string, params: Record<string, string>): Promise<T> {
    const query = new URLSearchParams(params);
    let res: Response;
    let body: unknown;
    try {
      res = await doFetch(`${base}/${method}?${query}`, {
        headers: { 'x-goog-api-key': opts.apiKey }, signal: AbortSignal.timeout(15_000),
      });
      body = await res.json().catch(e => { if (res.ok) throw e; return {}; }); // 途中で切れた答えを「動画なし」と読まない
    } catch {
      throw new YouTubeError('network');
    }
    if (res.ok) return body as T;
    const error = (body as ErrorBody).error;
    const reason = BY_REASON[error?.errors?.[0]?.reason ?? ''];
    if (reason) throw new YouTubeError(reason);
    if (res.status === 400 && /API key/i.test(error?.message ?? '')) throw new YouTubeError('key');
    throw new YouTubeError(res.status === 404 ? 'notFound' : 'temporary');
  }

  return {
    async videos(ids) {
      const found = new Map<string, FetchedMeta>();
      for (let i = 0; i < ids.length; i += 50) {
        const { items = [] } = await call<{ items?: ApiVideo[] }>('videos', {
          part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: '50',
        });
        for (const v of items) {
          const t = v.snippet.thumbnails ?? {};
          found.set(v.id, {
            title: v.snippet.title, channelTitle: v.snippet.channelTitle, publishedAt: v.snippet.publishedAt,
            thumbnailUrl: (t.medium ?? t.high ?? t.default)?.url ?? '',
            durationSec: parseDuration(v.contentDetails?.duration), embeddable: v.status?.embeddable ?? true,
          });
        }
      }
      return found;
    },
    async playlistPage(id, pageToken) {
      const page = await call<{ items?: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>('playlistItems', {
        part: 'contentDetails', playlistId: id, maxResults: '50', ...(pageToken && { pageToken }),
      });
      return { videoIds: (page.items ?? []).map(i => i.contentDetails.videoId), next: page.nextPageToken };
    },
  };
}

/** 配信予定などで長さが0や不明のときはnull */
export function parseDuration(iso?: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map(x => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s || null;
}

/** 1日の枠は太平洋時間の0時に戻る */
export function nextQuotaReset(now: Date): Date {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
  const today = day.format(now);
  const hour = 3_600_000;
  let t = Math.floor(now.getTime() / hour) * hour + hour;
  while (day.format(t) === today) t += hour;
  return new Date(t);
}
