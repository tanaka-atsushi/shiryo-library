import { ApiError } from './errors.ts';
import type { NoteDoc } from './shared/noteDoc.ts';
import type { Found, ImportResult, Memo, Note, Theme, Video, VideoMeta } from './shared/types.ts';

import type { MyPlaylist } from './youtube/client.ts';

export { ApiError };
export type { Found };

export type Choose = 'video' | 'playlist';
/** 登録する前の動画 */
export type Candidate = { youtubeId: string } & Pick<VideoMeta, 'title' | 'channelTitle' | 'thumbnailUrl' | 'durationSec'>;
export type VideoPatch = Partial<Pick<Video, 'status' | 'positionSec' | 'captions'>>;
/** 画面から保存を読み書きする窓口。失敗は、messageをそのまま画面に出せるApiErrorで知らせる */
export type Api = {
  status: () => Promise<{ loggedIn: boolean }>;
  videos: (theme?: number) => Promise<Video[]>;
  /** テーマの中の動画の番号を、テーマの順番で返す */
  order: (theme: number) => Promise<number[]>;
  themes: () => Promise<Theme[]>;
  importUrl: (url: string, themeId: number | null, choose?: Choose) => Promise<ImportResult | { needsChoice: true }>;
  /** ログインした人のプレイリスト。ログインしていなければ、codeがloginのエラーになる */
  myPlaylists: () => Promise<MyPlaylist[]>;
  /** プレイリストの中の動画を、1ページ読む。hiddenは、非公開や削除で見られない動画の数 */
  playlistVideos: (id: string, pageToken?: string) => Promise<{ videos: Candidate[]; hidden: number; next?: string }>;
  /** 選んだ動画を、並び順のまま取り込む */
  importVideos: (youtubeIds: string[], themeId: number | null) => Promise<ImportResult>;
  patchVideo: (id: number, patch: VideoPatch) => Promise<Video>;
  deleteVideo: (id: number) => Promise<unknown>;
  refreshVideo: (id: number) => Promise<Video>;
  setTags: (id: number, tags: string[]) => Promise<Video>;
  orderVideos: (ids: number[]) => Promise<unknown>;
  bulk: (ids: number[], change: { addThemeId?: number; removeThemeId?: number; addTags?: string[] }) => Promise<unknown>;
  /** 探す前に、メモとノートを読んでおく */
  prepareSearch: () => Promise<unknown>;
  search: (q: string, videos: Video[]) => Promise<Found[]>;
  memos: (videoId: number) => Promise<Memo[]>;
  addMemo: (videoId: number, memo: Pick<Memo, 'timeSec' | 'body'>) => Promise<Memo>;
  patchMemo: (id: number, patch: Partial<Pick<Memo, 'timeSec' | 'body'>>) => Promise<Memo>;
  deleteMemo: (id: number) => Promise<unknown>;
  note: (videoId: number) => Promise<Note>;
  saveNote: (videoId: number, baseRev: number, doc: NoteDoc) => Promise<Note>;
  image: (file: string) => Promise<Blob>;
  uploadImage: (image: Blob) => Promise<{ file: string }>;
  createTheme: (name: string, parentId: number | null) => Promise<Theme>;
  renameTheme: (id: number, name: string) => Promise<Theme>;
  deleteTheme: (id: number) => Promise<unknown>;
  /** テーマをparentIdの下へ移し、idsをその並びにする */
  moveTheme: (id: number, parentId: number | null, ids: number[]) => Promise<unknown>;
  /** テーマの中の動画を並べ替える */
  orderTheme: (id: number, ids: number[]) => Promise<unknown>;
};

const notReady = async (): Promise<never> => { throw new ApiError('internal', '保存の準備ができていません。この画面を読み直してください'); };
/** 中身は、画面を出す前にswitchToLocalが入れる */
export const api: Api = {
  status: notReady, videos: notReady, order: notReady, themes: notReady, importUrl: notReady, myPlaylists: notReady, playlistVideos: notReady, importVideos: notReady, patchVideo: notReady, deleteVideo: notReady,
  refreshVideo: notReady, setTags: notReady, orderVideos: notReady, bulk: notReady, prepareSearch: notReady, search: notReady, memos: notReady, addMemo: notReady,
  patchMemo: notReady, deleteMemo: notReady, note: notReady, saveNote: notReady, image: notReady, uploadImage: notReady,
  createTheme: notReady, renameTheme: notReady, deleteTheme: notReady, moveTheme: notReady, orderTheme: notReady,
};
