import { fromBlocks, type DocNode, type NoteDoc } from './shared/noteDoc.ts';
import type { StopReason, Stroke, VideoMeta } from './shared/types.ts';
import { openLibrary } from './store/db.ts';
import { YouTubeError, type YouTubeClient } from './youtube/client.ts';

export const NOW = new Date('2026-12-27T10:00:00Z');
export const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
export const metaAt = (at: Date, over: Partial<VideoMeta> = {}): VideoMeta => ({
  title: '題名', thumbnailUrl: 'https://i.ytimg.com/x.jpg', durationSec: 600, publishedAt: '2026-01-01T00:00:00Z',
  channelTitle: 'チャンネル', embeddable: true, fetchedAt: at.toISOString(), ...over,
});
/** 11文字の動画ID */
export const vid = (n: number | string) => String(n).padStart(11, 'v');

/** 改行ごとに段落を分けた、文字だけのノート */
export const textDoc = (text: string): NoteDoc => fromBlocks([{ id: 'a', kind: 'text', text }]);
/** 文字（改行で段落を分ける）と画像を並べたノート */
export const mixedDoc = (...parts: (string | DocNode)[]): NoteDoc =>
  ({ type: 'doc', content: parts.flatMap(x => typeof x === 'string' ? textDoc(x).content : [x]) });
export const pictureNode = (file: string, ink: Stroke[] = [], ratio = 0.5): DocNode => ({ type: 'picture', attrs: { file, ratio, ink } });

/** 模擬のYouTube。pagesはプレイリスト1つ分、missingは非公開などで応答に出ない動画 */
export function fakeClient(o: {
  pages?: string[][]; missing?: string[]; failPage?: { index: number; reason: StopReason }; failVideos?: StopReason;
} = {}): YouTubeClient & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async videos(ids) {
      if (o.failVideos) throw new YouTubeError(o.failVideos);
      asked.push(...ids);
      const { fetchedAt: _, ...meta } = metaAt(NOW);
      return new Map(ids.filter(id => !o.missing?.includes(id)).map(id => [id, { ...meta, title: `題名 ${id}` }]));
    },
    async playlistPage(_id, token) {
      const i = Number(token ?? 0);
      if (o.failPage?.index === i) throw new YouTubeError(o.failPage.reason);
      return { videoIds: o.pages?.[i] ?? [], next: o.pages && i + 1 < o.pages.length ? String(i + 1) : undefined };
    },
  };
}

const magic = (head: number[], size = 64) => { const b = new Uint8Array(Math.max(size, head.length)); b.set(head); return b; };
/** 先頭だけが本物の、中身のない画像 */
export const images = {
  png: (size?: number) => magic([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], size),
  jpg: () => magic([0xff, 0xd8, 0xff, 0xe0]),
  gif: () => magic([...Buffer.from('GIF89a')]),
  webp: () => magic([...Buffer.from('RIFF\0\0\0\0WEBP')]),
};

/** テストごとに空の保存場所を作る。使う側で fake-indexeddb/auto を読み込む */
export const freshDb = () => openLibrary({ name: crypto.randomUUID() });

/** 模擬のダウンロード。保存した順に名前と中身を覚える。failはその名前を含むファイルで失敗させ、duringは書いている間に動かす */
export function fakeDownloads() {
  const files: { name: string; blob: Blob }[] = [];
  const ui: { enabled: boolean }[] = [];
  const items = new Map<number, { id: number; state: string; error?: string; filename: string; exists: boolean }>();
  type Change = { id: number; exists?: { current?: boolean } };
  const listeners = new Set<(c: Change) => void>();
  let gone = new Set<number>();
  const fake = {
    files, ui, fail: '', folder: 'C:\\DL',
    /** なくなったと分かるまでの時間（ミリ秒） */
    slow: 1,
    /** 書いたファイルを消す。本物と同じく、searchは調べ始めるだけで、次に聞くまで分からない */
    removeFolder: () => { gone = new Set(items.keys()); }, during: async () => {}, erased: [] as number[],
    /** 控えと関係のないダウンロードが動いた知らせ */
    other: () => listeners.forEach(fn => fn({ id: 999 })),
    names: () => files.map(f => f.name.replace(/^.*?\//, '')),
    downloads: {
      async download(o: { url: string; filename: string; conflictAction: string; saveAs: boolean }) {
        const { resolveObjectURL } = await import('node:buffer');
        const id = items.size + 1, blob = resolveObjectURL(o.url) as unknown as Blob;
        items.set(id, { id, state: 'in_progress', filename: '', exists: false });
        const bytes = await blob.arrayBuffer();
        await fake.during();
        setTimeout(() => {
          const bad = fake.fail && o.filename.includes(fake.fail);
          items.set(id, { id, state: bad ? 'interrupted' : 'complete', error: bad ? 'FILE_NO_SPACE' : undefined, filename: `${fake.folder}\\${o.filename.replaceAll('/', '\\')}`, exists: !bad });
          if (!bad) files.push({ name: o.filename, blob: new Blob([bytes], { type: blob.type }) });
          listeners.forEach(fn => fn({ id }));
        }, 1);
        return id;
      },
      search: async ({ id }: { id: number }) => {
        const item = items.get(id);
        if (item && gone.has(id)) setTimeout(() => { items.set(id, { ...item, exists: false }); listeners.forEach(fn => fn({ id, exists: { current: false } })); }, fake.slow);
        return item ? [item] : [];
      },
      erase: async ({ id }: { id: number }) => { fake.erased.push(id); items.delete(id); return [id]; },
      setUiOptions: async (o: { enabled: boolean }) => { ui.push(o); },
      onChanged: { addListener: (fn: (c: Change) => void) => { listeners.add(fn); }, removeListener: (fn: (c: Change) => void) => { listeners.delete(fn); } },
    },
  };
  return fake;
}
