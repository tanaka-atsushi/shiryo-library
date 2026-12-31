import { ApiError } from '../errors.ts';
import { YouTubeError, createYouTubeClient, type YouTubeClient } from './client.ts';

/** Googleへのログインの許可の印（トークン）は、Chromeが覚える。こちらでは保存しない。ログインしていなければnull */
async function savedToken(): Promise<string | null> {
  try {
    return (await chrome.identity.getAuthToken({ interactive: false })).token ?? null;
  } catch (e) {
    if (navigator.onLine === false || /connection|network|internet/i.test((e as Error).message)) throw new YouTubeError('network');
    return null;
  }
}

/** ログインの窓を出す。許可されるまで待つ */
export async function login(): Promise<void> {
  try {
    await chrome.identity.getAuthToken({ interactive: true });
  } catch (e) {
    const { message } = e as Error;
    throw new ApiError('login', /did not approve|cancel/i.test(message)
      ? 'ログインが終わっていません。使うには、もう一度押して許可してください'
      : `Googleにログインできませんでした。もう一度試してください（${message}）`);
  }
}
/** Chromeが覚えている許可の印と、選んだアカウントを忘れさせる */
export const logout = () => chrome.identity.clearAllCachedAuthTokens();

/** ログインした人としてYouTubeから読む。ログインしていなければnull */
export async function currentClient(baseUrl?: string): Promise<YouTubeClient | null> {
  // つながらないだけなら、ログインしていないとはみなさない。使うときに、つながらないと伝わる
  if (await savedToken().catch(() => '') === null) return null;
  return createYouTubeClient({ baseUrl, token: async expired => {
    if (expired) await chrome.identity.removeCachedAuthToken({ token: expired });
    const token = await savedToken();
    if (!token) throw new YouTubeError('login');
    return token;
  } });
}
