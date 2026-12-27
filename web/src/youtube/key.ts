import { ApiError } from '../errors.ts';
import { createYouTubeClient, type YouTubeClient } from './client.ts';

const NAME = 'youtubeApiKey';
const read = async () => (await chrome.storage.local.get(NAME))[NAME] as string | undefined;

/** 画面に出してよいのは、設定済みかどうかだけ */
export const hasKey = async () => !!await read();

export async function saveKey(key: string): Promise<void> {
  const clean = key.trim();
  if (!/^[\w.-]{20,200}$/.test(clean)) {
    throw new ApiError('invalid', 'APIキーの形ではありません。Google Cloudの画面から、キーだけをコピーして貼ってください');
  }
  // アドオンの画面だけが読めるようにし、YouTubeのページで動くコードからは見えなくする
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.local.set({ [NAME]: clean });
}
export const removeKey = () => chrome.storage.local.remove(NAME);

/** キーが未設定ならnull */
export async function currentClient(baseUrl?: string): Promise<YouTubeClient | null> {
  const apiKey = await read();
  return apiKey ? createYouTubeClient({ apiKey, baseUrl }) : null;
}
