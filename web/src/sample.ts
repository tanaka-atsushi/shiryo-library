import type { Video } from '../../shared/types.ts';

/** テスト用の見本 */
export const sampleVideo: Video = {
  id: 1, youtubeId: 'v0000000001', sourceUrl: 'https://www.youtube.com/watch?v=v0000000001', customName: null,
  status: 'unwatched', positionSec: 0, unavailable: false, createdAt: '2026-12-27T00:00:00.000Z',
  meta: { title: '統計学の基礎', thumbnailUrl: 'data:,', durationSec: 600, publishedAt: '2026-01-01T00:00:00Z',
    channelTitle: '統計室', embeddable: true, fetchedAt: '2026-12-27T00:00:00.000Z' },
  themeIds: [], tags: [], memoTimes: [], memoCount: 0, hasNote: false,
};
