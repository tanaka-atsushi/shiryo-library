import { api, type Api } from './api.ts';
import { ApiError } from './errors.ts';
import { SETUP } from './format.ts';
import { write, type LibraryDb, type Tx } from './store/db.ts';
import { readImage, saveImage } from './store/images.ts';
import * as read from './store/input.ts';
import * as memos from './store/memos.ts';
import * as notes from './store/notes.ts';
import { prepareSearch, searchVideos } from './store/search.ts';
import * as themes from './store/themes.ts';
import * as videos from './store/videos.ts';
import { YouTubeError, type YouTubeClient } from './youtube/client.ts';
import { importUrl, importVideos } from './youtube/importUrl.ts';
import { refreshVideos } from './youtube/refresh.ts';

/** ytは、後からログインしても使えるよう、そのたびに尋ねる */
export type LocalDeps = { db: LibraryDb; yt: () => Promise<YouTubeClient | null>; now: () => Date };

const YOUTUBE_FAILED = {
  quota: '本日の取得上限に達しました。明日もう一度試してください',
  login: 'Googleへのログインが必要です',
  setup: SETUP,
  network: 'YouTubeに接続できませんでした。ネット接続を確かめてください',
  temporary: 'YouTubeが一時的に応答できません。少し待ってから試してください',
  notFound: 'YouTubeで見つかりませんでした',
};
function forScreen(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof YouTubeError) return new ApiError(e.reason, YOUTUBE_FAILED[e.reason]);
  const { name } = e as Error;
  if (name === 'QuotaExceededError') return new ApiError('full', '保存できませんでした。パソコンの空き容量を確かめてください');
  // 接続が閉じている。アドオンが更新された後の、古い画面で起きる
  if (name === 'InvalidStateError') return new ApiError('outdated', 'アドオンが更新されました。この画面を読み直してください');
  console.error(e);
  return new ApiError('internal', '処理できませんでした。もう一度試してください');
}
/** 失敗を、画面に出せる文にする */
const guard = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch (e) { throw forScreen(e); }
};

/** Chromeの中の保存を使うapi */
export function createLocalApi({ db, yt, now }: LocalDeps): Api {
  const video = async (tx: LibraryDb | Tx, id: number) => {
    const found = await videos.getVideo(tx, id, now());
    if (!found) throw new ApiError('notFound', '動画が見つかりません');
    return found;
  };
  const loggedIn = async () => {
    const client = await yt();
    if (!client) throw new YouTubeError('login');
    return client;
  };
  return {
    status: () => guard(async () => ({ loggedIn: await yt() !== null })),
    videos: theme => guard(() => videos.listVideos(db, now(), { themeId: theme })),
    order: theme => guard(() => videos.themeOrder(db, theme)),
    themes: () => guard(() => themes.listThemes(db)),
    importUrl: (url, themeId, choose) => guard(async () =>
      importUrl({ db, yt: await yt(), now }, { url: read.text(url, 'URL', 2000), themeId, choose })),
    myPlaylists: () => guard(async () => {
      try { return await (await loggedIn()).myPlaylists(); } catch (e) {
        if (e instanceof YouTubeError && e.reason === 'notFound') {
          throw new ApiError('notFound', 'ログインしたアカウントに、YouTubeのチャンネルがありません。別のアカウントで使っていないか確かめてください');
        }
        throw e;
      }
    }),
    playlistVideos: (id, pageToken) => guard(async () => {
      const client = await loggedIn(), { videoIds, next } = await client.playlistPage(id, pageToken);
      const ids = [...new Set(videoIds)], found = await client.videos(ids);
      const videos = ids.flatMap(youtubeId => { const meta = found.get(youtubeId); return meta ? [{ youtubeId, ...meta }] : []; });
      return { videos, hidden: ids.length - videos.length, next };
    }),
    importVideos: (youtubeIds, themeId) => guard(async () => importVideos({ db, yt: await yt(), now }, { youtubeIds, themeId })),
    patchVideo: (id, p) => guard(async () => {
      const patch = {
        status: read.opt(p.status, read.status), positionSec: read.opt(p.positionSec, read.seconds), captions: read.opt(p.captions, read.captions),
      };
      return write(db, async tx => { await videos.updateVideo(tx, id, patch); return video(tx, id); });
    }),
    deleteVideo: id => guard(() => videos.deleteVideo(db, id)),
    refreshVideo: id => guard(async () => {
      const target = await video(db, id);
      await refreshVideos({ db, yt: await yt(), now }, [target]);
      return video(db, id);
    }),
    setTags: (id, list) => guard(async () => {
      const tags = read.texts(list, 'タグ');
      return write(db, async tx => { await videos.needVideo(tx, id); await videos.setTags(tx, id, tags); return video(tx, id); });
    }),
    orderVideos: ids => guard(() => videos.reorderVideos(db, read.ids(ids))),
    bulk: (list, change) => guard(async () => {
      const ids = read.ids(list), tags = read.opt(change.addTags, v => read.texts(v, 'タグ'));
      await write(db, async tx => {
        for (const id of ids) await videos.needVideo(tx, id);
        if (change.addThemeId !== undefined) await themes.addToTheme(tx, change.addThemeId, ids);
        if (change.removeThemeId !== undefined) await themes.removeFromTheme(tx, change.removeThemeId, ids);
        if (tags) await videos.addTags(tx, ids, tags);
      });
    }),
    memos: id => guard(async () => { await video(db, id); return memos.listMemos(db, id); }),
    addMemo: (id, m) => guard(async () => memos.createMemo(db, id, { timeSec: read.timeSec(m.timeSec), body: read.memoBody(m.body) }, now())),
    patchMemo: (id, p) => guard(async () => {
      const patch: Partial<memos.MemoInput> = {};
      if (p.timeSec !== undefined) patch.timeSec = read.timeSec(p.timeSec);
      if (p.body !== undefined) patch.body = read.memoBody(p.body);
      return memos.updateMemo(db, id, patch, now());
    }),
    deleteMemo: id => guard(() => memos.deleteMemo(db, id)),
    note: id => guard(async () => { await video(db, id); return notes.getNote(db, id); }),
    saveNote: (id, baseRev, doc) => guard(async () => notes.saveNote(db, id, read.rev(baseRev), read.doc(doc), now())),
    prepareSearch: () => guard(() => prepareSearch(db)),
    search: (q, list) => guard(async () => searchVideos(db, list, read.text(q, '検索の語'), now())),
    image: file => guard(() => readImage(db, file)),
    uploadImage: image => guard(() => saveImage(db, image, now())),
    createTheme: (name, parentId) => guard(async () => themes.createTheme(db, read.text(name, 'テーマの名前', 100), parentId)),
    renameTheme: (id, name) => guard(async () => themes.updateTheme(db, id, { name: read.text(name, 'テーマの名前', 100) })),
    deleteTheme: id => guard(() => themes.deleteTheme(db, id)),
    moveTheme: (id, parentId, ids) => guard(() => themes.moveTheme(db, id, parentId, read.ids(ids))),
    orderTheme: (id, ids) => guard(() => themes.reorderTheme(db, id, read.ids(ids))),
  };
}

/** 画面が使うapiを、Chromeの中の保存に切り替える */
export const switchToLocal = (deps: LocalDeps) => { Object.assign(api, createLocalApi(deps)); };
