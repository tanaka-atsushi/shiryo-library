import type { StopReason, VideoMeta } from '../../shared/types.ts';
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
