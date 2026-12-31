import type { StopReason, VideoMeta } from '../shared/types.ts';

export type FetchedMeta = Omit<VideoMeta, 'fetchedAt'>;
export type YouTubeClient = {
  videos(ids: string[]): Promise<Map<string, FetchedMeta>>;
  playlistPage(id: string, pageToken?: string): Promise<{ videoIds: string[]; next?: string }>;
  /** ログインした人のプレイリストを、非公開のものも含めて、すべて読む */
  myPlaylists(): Promise<MyPlaylist[]>;
};
export type MyPlaylist = { id: string; title: string; channelTitle: string; thumbnailUrl: string; count: number; privacy: string };
/** 高く評価した動画は、YouTubeがこのIDのプレイリストとして扱う */
export const LIKED = 'LL';

export class YouTubeError extends Error {
  readonly reason: StopReason;
  constructor(reason: StopReason) {
    super(`YouTube: ${reason}`);
    this.reason = reason;
  }
}

const BY_REASON: Record<string, StopReason> = {
  quotaExceeded: 'quota', dailyLimitExceeded: 'quota',
  insufficientPermissions: 'login', accessNotConfigured: 'setup',
  playlistNotFound: 'notFound', playlistItemsNotAccessible: 'notFound',
};

type Thumbnails = Record<string, { url: string }>;
const thumbnailOf = (t: Thumbnails = {}) => (t.medium ?? t.high ?? t.default)?.url ?? '';
type ApiVideo = {
  id: string; status?: { embeddable?: boolean }; contentDetails?: { duration?: string };
  snippet: { title: string; channelTitle: string; publishedAt: string; thumbnails?: Thumbnails };
};
type ApiPlaylist = {
  id: string; snippet: { title: string; channelTitle: string; thumbnails?: Thumbnails };
  contentDetails: { itemCount: number }; status: { privacyStatus: string };
};
type ErrorBody = { error?: { errors?: { reason?: string }[] } };

type Options = {
  /** 許可の印を渡す。expiredは期限が切れていた印で、渡すと取り直す */
  token: (expired?: string) => Promise<string>;
  baseUrl?: string; fetch?: (url: string, init?: RequestInit) => Promise<Response>;
};
export function createYouTubeClient(opts: Options): YouTubeClient {
  const base = opts.baseUrl ?? 'https://www.googleapis.com/youtube/v3';
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(method: string, params: Record<string, string>, expired?: string): Promise<T> {
    const token = await opts.token(expired);
    let res: Response;
    let body: unknown;
    try {
      res = await doFetch(`${base}/${method}?${new URLSearchParams(params)}`, {
        headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000),
      });
      body = await res.json().catch(e => { if (res.ok) throw e; return {}; }); // 途中で切れた答えを「動画なし」と読まない
    } catch {
      throw new YouTubeError('network');
    }
    if (res.ok) return body as T;
    if (res.status === 401) {
      if (expired) throw new YouTubeError('login');
      return call(method, params, token);
    }
    throw new YouTubeError(BY_REASON[(body as ErrorBody).error?.errors?.[0]?.reason ?? ''] ?? (res.status === 404 ? 'notFound' : 'temporary'));
  }

  return {
    async videos(ids) {
      const found = new Map<string, FetchedMeta>();
      for (let i = 0; i < ids.length; i += 50) {
        const { items = [] } = await call<{ items?: ApiVideo[] }>('videos', {
          part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: '50',
        });
        for (const v of items) {
          found.set(v.id, {
            title: v.snippet.title, channelTitle: v.snippet.channelTitle, publishedAt: v.snippet.publishedAt,
            thumbnailUrl: thumbnailOf(v.snippet.thumbnails),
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
    async myPlaylists() {
      const all: MyPlaylist[] = [];
      let next: string | undefined;
      do {
        const page: { items?: ApiPlaylist[]; nextPageToken?: string } = await call('playlists', {
          part: 'snippet,contentDetails,status', mine: 'true', maxResults: '50', ...(next && { pageToken: next }),
        });
        for (const { id, snippet, contentDetails, status } of page.items ?? []) {
          all.push({ id, title: snippet.title, channelTitle: snippet.channelTitle, thumbnailUrl: thumbnailOf(snippet.thumbnails), count: contentDetails.itemCount, privacy: status.privacyStatus });
        }
        next = page.nextPageToken;
      } while (next);
      return all;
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
