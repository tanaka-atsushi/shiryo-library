import { ApiError } from './errors.ts';
import type { Found, ImportResult, Memo, Note, NoteBlock, Theme, Video } from '../../shared/types.ts';

export { ApiError };
export type { Found };

async function call<T>(method: string, path: string, body?: unknown, accept: number[] = [], keepalive = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, keepalive, ...(body instanceof Blob ? { body }
        : body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('offline', 'アプリに接続できません。起動しているか確かめてください');
  }
  const data = await res.json().catch(() => null);
  if (res.ok || accept.includes(res.status)) return data as T;
  throw new ApiError(data?.error?.code ?? 'internal', data?.error?.message ?? 'アプリに接続できません。起動しているか確かめてください');
}

const KEEPALIVE_MAX = 60_000; // 閉じた後も続く通信は、ブラウザが64KBまでに制限している
export type Choose = 'video' | 'playlist';
export type VideoPatch = Partial<Pick<Video, 'customName' | 'status' | 'positionSec'>>;
const http = {
  status: () => call<{ hasKey: boolean }>('GET', '/status'),
  videos: (theme?: number) => call<Video[]>('GET', theme === undefined ? '/videos' : `/videos?theme=${theme}`),
  /** テーマの中の動画の番号を、テーマの順番で返す */
  order: async (theme: number) => (await call<Video[]>('GET', `/videos?theme=${theme}`)).map(v => v.id),
  themes: () => call<Theme[]>('GET', '/themes'),
  importUrl: (url: string, themeId: number | null, choose?: Choose) =>
    call<ImportResult | { needsChoice: true }>('POST', '/import', { url, themeId, choose }, [409]),
  /** leavingは、画面を閉じる間際の通信に付ける */
  patchVideo: (id: number, patch: VideoPatch, leaving = false) => call<Video>('PATCH', `/videos/${id}`, patch, [], leaving),
  deleteVideo: (id: number) => call('DELETE', `/videos/${id}`),
  refreshVideo: (id: number) => call<Video>('POST', `/videos/${id}/refresh`),
  setTags: (id: number, tags: string[]) => call<Video>('PUT', `/videos/${id}/tags`, { tags }),
  orderVideos: (ids: number[]) => call('PUT', '/videos/order', { ids }),
  bulk: (ids: number[], change: { addThemeId?: number; removeThemeId?: number; addTags?: string[] }) =>
    call('POST', '/videos/bulk', { ids, ...change }),
  memos: (videoId: number) => call<Memo[]>('GET', `/videos/${videoId}/memos`),
  addMemo: (videoId: number, memo: Pick<Memo, 'timeSec' | 'body'>) => call<Memo>('POST', `/videos/${videoId}/memos`, memo),
  patchMemo: (id: number, patch: Partial<Pick<Memo, 'timeSec' | 'body'>>) => call<Memo>('PATCH', `/memos/${id}`, patch),
  deleteMemo: (id: number) => call('DELETE', `/memos/${id}`),
  note: (videoId: number) => call<Note>('GET', `/videos/${videoId}/note`),
  /** 小さければ、画面を閉じても最後まで届く */
  saveNote: (videoId: number, baseRev: number, blocks: NoteBlock[]) => call<Note>('PUT', `/videos/${videoId}/note`, { baseRev, blocks }, [],
    new Blob([JSON.stringify(blocks)]).size < KEEPALIVE_MAX),
  /** すぐ使えるURLか、読み込む途中の画像 */
  image: (file: string): string | Promise<Blob> => `/api/images/${file}`,
  uploadImage: (image: Blob) => call<{ file: string }>('POST', '/images', image),
  createTheme: (name: string, parentId: number | null) => call<Theme>('POST', '/themes', { name, parentId }),
  renameTheme: (id: number, name: string) => call<Theme>('PATCH', `/themes/${id}`, { name }),
  deleteTheme: (id: number) => call('DELETE', `/themes/${id}`),
  orderTheme: (id: number, ids: number[]) => call('PUT', `/themes/${id}/order`, { ids }),
};
/** searchは、Chromeの中の保存を使うときだけある */
export type Api = typeof http & { search?: (q: string, videos: Video[]) => Promise<Found[]> };
export const api: Api = http;
