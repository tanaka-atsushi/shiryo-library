import type { NoteBlock } from '../../../shared/types.ts';
import type { LibraryDb } from '../store/db.ts';
import { saveImage } from '../store/images.ts';
import { createMemo } from '../store/memos.ts';
import { saveNote } from '../store/notes.ts';
import { addToTheme, createTheme, reorderTheme } from '../store/themes.ts';
import { insertVideo, putMeta, reorderVideos, setTags, updateVideo } from '../store/videos.ts';
import { NOW, images, metaAt, vid } from '../testing.ts';

/** 順番、タグ、メモ、画像と書き込みのあるノートがそろった、テスト用のライブラリ。画像の名前を返す */
export async function fill(db: LibraryDb): Promise<string> {
  for (const n of [1, 2, 3]) await insertVideo(db, { youtubeId: vid(n), sourceUrl: `https://youtu.be/${vid(n)}` }, NOW);
  await reorderVideos(db, [2, 3, 1]);
  await putMeta(db, 1, metaAt(NOW, { title: 'YouTubeの題名' }));
  await updateVideo(db, 1, { customName: '自分の名前', status: 'watching', positionSec: 75 });
  await setTags(db, 1, ['統計', '重要']);
  const parent = await createTheme(db, '統計', null);
  await createTheme(db, '分布', parent.id);
  await addToTheme(db, parent.id, [1, 2, 3]);
  await reorderTheme(db, parent.id, [3, 1, 2]);
  await createMemo(db, 1, { timeSec: 80, body: '時刻のあるメモ' }, NOW);
  await createMemo(db, 1, { timeSec: null, body: '全体のメモ' }, NOW);
  const { file } = await saveImage(db, new Blob([images.png(300)]), NOW);
  const blocks: NoteBlock[] = [
    { id: 'a', kind: 'text', text: '左右対称' },
    { id: 'b', kind: 'image', file, ratio: 0.5, timeSec: 75, caption: '図', ink: [{ tool: 'pen', color: '#e0263c', width: 6, points: [[1, 2], [30, 40]] }] },
  ];
  await saveNote(db, 1, 0, blocks, NOW);
  return file;
}

/** 保存しているもの全部。画像は中身を文字にして比べる */
export async function dump(db: LibraryDb) {
  const [videos, themes, themeVideos, memos, notes, rows] = await Promise.all([
    db.getAll('videos'), db.getAll('themes'), db.getAll('themeVideos'), db.getAll('memos'), db.getAll('notes'), db.getAll('images')]);
  const pictures = await Promise.all(rows.map(async r => ({ file: r.file, type: r.blob.type, bytes: [...new Uint8Array(await r.blob.arrayBuffer())].join() })));
  return { videos, themes, themeVideos, memos, notes, pictures };
}
