import type { StopReason, VideoMeta } from '../shared/types.ts';

export type FetchedMeta = Omit<VideoMeta, 'fetchedAt'>;
export type PlaylistPage = { videoIds: string[]; next?: string };
export type YouTubeClient = {
  videos(ids: string[]): Promise<Map<string, FetchedMeta>>;
  playlistPage(id: string, pageToken?: string): Promise<PlaylistPage>;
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

type Thumbnails = Record<string, { url: string }>;
const thumbnailOf = (t: Thumbnails = {}) => (t.medium ?? t.high ?? t.default)?.url ?? '';
type ApiVideo = {
  id: string; status?: { embeddable?: boolean }; contentDetails?: { duration?: string };
  snippet: { title: string; channelTitle: string; publishedAt: string; thumbnails?: Thumbnails };
};
type ErrorBody = { error?: { message?: string; errors?: { reason?: string }[] } };

/** ログインの許可の印が切れたか、取り消された */
export class LoginExpired extends Error {}

type Where = { baseUrl?: string; fetch?: (url: string, init?: RequestInit) => Promise<Response> };
/** headersで名乗って、YouTubeに問い合わせる手続きを作る */
function caller(headers: Record<string, string>, opts: Where) {
  const base = opts.baseUrl ?? 'https://www.googleapis.com/youtube/v3';
  const doFetch = opts.fetch ?? fetch;

  return async function call<T>(method: string, params: Record<string, string>): Promise<T> {
    const query = new URLSearchParams(params);
    let res: Response;
    let body: unknown;
    try {
      res = await doFetch(`${base}/${method}?${query}`, {
        headers, signal: AbortSignal.timeout(15_000),
      });
      body = await res.json().catch(e => { if (res.ok) throw e; return {}; }); // 途中で切れた答えを「動画なし」と読まない
    } catch {
      throw new YouTubeError('network');
    }
    if (res.ok) return body as T;
    if (res.status === 401) throw new LoginExpired();
    const error = (body as ErrorBody).error;
    const reason = BY_REASON[error?.errors?.[0]?.reason ?? ''];
    if (reason) throw new YouTubeError(reason);
    if (res.status === 400 && /API key/i.test(error?.message ?? '')) throw new YouTubeError('key');
    throw new YouTubeError(res.status === 404 ? 'notFound' : 'temporary');
  };
}

async function readPlaylistPage(call: ReturnType<typeof caller>, id: string, pageToken?: string): Promise<PlaylistPage> {
  const page = await call<{ items?: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>('playlistItems', {
    part: 'contentDetails', playlistId: id, maxResults: '50', ...(pageToken && { pageToken }),
  });
  return { videoIds: (page.items ?? []).map(i => i.contentDetails.videoId), next: page.nextPageToken };
}
/** tokenの持ち主が見られるプレイリストを、非公開や高評価も含めて、1ページ読む */
export const readMyPlaylistPage = ({ token, ...where }: Where & { token: string }, id: string, pageToken?: string) =>
  readPlaylistPage(caller({ authorization: `Bearer ${token}` }, where), id, pageToken);

export type MyPlaylist = { id: string; title: string; channelTitle: string; thumbnailUrl: string; count: number; privacy: string };
type ApiPlaylist = {
  id: string; snippet: { title: string; channelTitle: string; thumbnails?: Thumbnails };
  contentDetails: { itemCount: number }; status: { privacyStatus: string };
};
/** tokenの持ち主のプレイリストを、非公開のものも含めて、すべて読む */
export async function readMyPlaylists({ token, ...where }: Where & { token: string }): Promise<MyPlaylist[]> {
  const call = caller({ authorization: `Bearer ${token}` }, where);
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
}

export function createYouTubeClient({ apiKey, ...where }: Where & { apiKey: string }): YouTubeClient {
  const call = caller({ 'x-goog-api-key': apiKey }, where);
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
    playlistPage: (id, pageToken) => readPlaylistPage(call, id, pageToken),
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
