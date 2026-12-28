import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import { fromBlocks, type OldBlock } from '../shared/noteDoc.ts';
import type { Memo, Note, Theme, Video, VideoMeta } from '../shared/types.ts';
import { ApiError } from '../errors.ts';
import { announce } from './changes.ts';

export type VideoRow = Pick<Video,
  'id' | 'youtubeId' | 'sourceUrl' | 'customName' | 'status' | 'positionSec' | 'unavailable' | 'createdAt' | 'tags' | 'hasNote'
> & { position: number };
export type MetaRow = VideoMeta & { videoId: number };
export type ThemeRow = Omit<Theme, 'videoCount'>;
export type ThemeVideoRow = { themeId: number; videoId: number; position: number };
/** unusedSinceは、ノートから外した日時。使っている間はない */
export type ImageRow = { file: string; blob: Blob; savedAt: string; backedUp: boolean; unusedSince?: string };

interface Schema extends DBSchema {
  videos: { key: number; value: VideoRow; indexes: { youtubeId: string; position: number } };
  /** YouTubeから得た、30日で消す情報 */
  meta: { key: number; value: MetaRow };
  themes: { key: number; value: ThemeRow };
  themeVideos: { key: [number, number]; value: ThemeVideoRow; indexes: { videoId: number } };
  memos: { key: number; value: Memo; indexes: { videoId: number } };
  notes: { key: number; value: Note };
  images: { key: string; value: ImageRow };
  state: { key: string; value: unknown };
}
/** まだ控えていない変更。nは変更の回数、sinceはその始まり */
export type Changes = { n: number; since: string };
type Name = StoreNames<Schema>;
export type LibraryDb = IDBPDatabase<Schema>;
export type Tx = IDBPTransaction<Schema, Name[], 'readwrite'>;

const VERSION = 2;
const STORES: Name[] = ['videos', 'meta', 'themes', 'themeVideos', 'memos', 'notes', 'images', 'state'];

function create(db: LibraryDb) {
  const videos = db.createObjectStore('videos', { keyPath: 'id', autoIncrement: true });
  videos.createIndex('youtubeId', 'youtubeId', { unique: true });
  videos.createIndex('position', 'position');
  db.createObjectStore('meta', { keyPath: 'videoId' });
  db.createObjectStore('themes', { keyPath: 'id', autoIncrement: true });
  db.createObjectStore('themeVideos', { keyPath: ['themeId', 'videoId'] }).createIndex('videoId', 'videoId');
  db.createObjectStore('memos', { keyPath: 'id', autoIncrement: true }).createIndex('videoId', 'videoId');
  db.createObjectStore('notes', { keyPath: 'videoId' });
  db.createObjectStore('images', { keyPath: 'file' });
  db.createObjectStore('state');
}
/** 版1から2へ: ノートを、書式を付けられる形に変える */
async function toDocs(tx: IDBPTransaction<Schema, Name[], 'versionchange'>) {
  for (let c = await tx.objectStore('notes').openCursor(); c; c = await c.continue()) {
    const { blocks, ...note } = c.value as unknown as Omit<Note, 'doc'> & { blocks: OldBlock[] };
    await c.update({ ...note, doc: fromBlocks(blocks) });
  }
  // 変える前の控えを上書きしないよう、次の控えは新しい名前で書く
  const state = tx.objectStore('state'), backup = await state.get('backup') as Record<string, unknown> | undefined;
  if (backup) { const { mark: _, hash: _h, ...rest } = backup; await state.put(rest, 'backup'); }
}

/** onOutdatedは、アドオンの更新などでこの画面の接続が使えなくなったときに呼ぶ。画面の読み直しを促すこと */
export async function openLibrary({ name = 'library', onOutdated }: { name?: string; onOutdated?: () => void } = {}): Promise<LibraryDb> {
  try {
    const db: LibraryDb = await openDB<Schema>(name, VERSION, {
      async upgrade(db, from, _to, tx) {
        if (from < 1) create(db);
        // 途中でつまずいたら、半分だけ変えて終わらないよう、すべて取り消す
        else await toDocs(tx).catch(() => { tx.done.catch(() => {}); try { tx.abort(); } catch { /* すでに取り消されている */ } });
      },
      blocking() { db.close(); onOutdated?.(); },
      terminated() { onOutdated?.(); },
    });
    return db;
  } catch (e) {
    if ((e as Error).name !== 'VersionError') throw e;
    throw new ApiError('outdated', '保存した内容は、このアドオンより新しい版で作られています。アドオンを新しい版に戻してください');
  }
}

/**
 * 変更を1つの取引にまとめる。workが失敗したら、すべて取り消す。取引を渡すと、その取引に加わる。
 * workの中で、保存以外の処理（通信や画像の変換）を待たないこと。取引がそこで終わってしまう
 */
export async function write<T>(db: LibraryDb | Tx, work: (tx: Tx) => Promise<T>): Promise<T> {
  if ('objectStore' in db) return work(db);
  const tx = db.transaction(STORES, 'readwrite');
  try {
    const result = await work(tx);
    const state = tx.objectStore('state'), old = await state.get('changes') as Changes | undefined;
    await state.put({ n: (old?.n ?? 0) + 1, since: old?.since ?? new Date().toISOString() } satisfies Changes, 'changes');
    await tx.done;
    announce();
    return result;
  } catch (e) {
    tx.done.catch(() => {}); // 取り消しの知らせは、元の失敗と同じなので使わない
    try { tx.abort(); } catch { /* 保存側の失敗で、すでに取り消されている */ }
    throw e;
  }
}

/** 自動で決まる番号を付けて足す */
export const add = async <S extends 'videos' | 'themes' | 'memos'>(tx: Tx, store: S, row: Omit<Schema[S]['value'], 'id'>): Promise<number> =>
  await tx.objectStore(store).add(row as Schema[S]['value']) as number;
