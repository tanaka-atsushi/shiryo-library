import { ApiError } from '../errors.ts';
import { forScreen } from '../localApi.ts';
import { LoginExpired, YouTubeError, readMyPlaylistPage, readMyPlaylists, type MyPlaylist, type PlaylistPage } from './client.ts';

/** ログインと許可は、Chromeに任せる。許可の印（トークン）はChromeが覚えるので、こちらでは保存しない */
async function getToken(interactive: boolean): Promise<string | null> {
  try {
    return (await chrome.identity.getAuthToken({ interactive })).token ?? null;
  } catch (e) {
    if (!interactive) return null;
    const { message } = e as Error;
    throw new ApiError('login', /did not approve|cancel/i.test(message)
      ? 'ログインが終わっていません。使うには、もう一度押して許可してください'
      : `Googleにログインできませんでした。もう一度試してください（${message}）`);
  }
}

/** 許可の印を使って読む。期限が切れていれば、取り直して1回だけやり直す。ログインしていなければnull */
async function withToken<T>(login: boolean, missing: string, read: (token: string) => Promise<T>): Promise<T | null> {
  for (let retried = false; ; retried = true) {
    const token = await getToken(login);
    if (!token) return null;
    try {
      return await read(token);
    } catch (e) {
      if (e instanceof LoginExpired) {
        await chrome.identity.removeCachedAuthToken({ token });
        if (!retried) continue;
        throw new ApiError('login', 'ログインの期限が切れました。ログアウトしてから、ログインし直してください');
      }
      if (e instanceof YouTubeError && e.reason === 'key') {
        throw new ApiError('key', 'プレイリストを読めませんでした。ログイン用のIDを作ったGoogle Cloudのプロジェクトで、YouTube Data API v3を有効にしてください');
      }
      if (e instanceof YouTubeError && e.reason === 'notFound') {
        throw new ApiError('notFound', missing);
      }
      throw forScreen(e);
    }
  }
}

/** 自分のプレイリスト。ログインしていなければnull。loginなら、必要なときにGoogleのログインの窓を出す */
export const myPlaylists = (login: boolean, baseUrl?: string): Promise<MyPlaylist[] | null> =>
  withToken(login, 'ログインしたアカウントに、YouTubeのチャンネルがありません。別のアカウントで使っていないか確かめてください', token => readMyPlaylists({ token, baseUrl }));

/** 高く評価した動画は、YouTubeがこのIDのプレイリストとして扱う */
export const LIKED = 'LL';
/** 自分のプレイリストの中の動画を、1ページ読む */
export async function playlistVideos(id: string, pageToken?: string, baseUrl?: string): Promise<PlaylistPage> {
  const page = await withToken(false, 'プレイリストが見つかりません。YouTubeで消していないか確かめてください', token => readMyPlaylistPage({ token, baseUrl }, id, pageToken));
  if (!page) throw new ApiError('login', 'ログインの期限が切れました。一覧へ戻り、ログアウトしてから、ログインし直してください');
  return page;
}

/** Chromeが覚えている許可の印と、選んだアカウントを忘れさせる */
export const logout = () => chrome.identity.clearAllCachedAuthTokens();
