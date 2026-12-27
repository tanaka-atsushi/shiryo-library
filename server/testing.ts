import type { VideoMeta } from '../shared/types.ts';

export const NOW = new Date('2026-12-27T10:00:00Z');
export const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
export const metaAt = (at: Date, over: Partial<VideoMeta> = {}): VideoMeta => ({
  title: '題名', thumbnailUrl: 'https://i.ytimg.com/x.jpg', durationSec: 600, publishedAt: '2026-01-01T00:00:00Z',
  channelTitle: 'チャンネル', embeddable: true, fetchedAt: at.toISOString(), ...over,
});
/** 11文字の動画ID */
export const vid = (n: number | string) => String(n).padStart(11, 'v');
