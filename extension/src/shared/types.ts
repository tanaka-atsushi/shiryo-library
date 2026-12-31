import type { NoteDoc } from './noteDoc.ts';

export type VideoStatus = 'unwatched' | 'watching' | 'watched';
export type VideoMeta = {
  title: string; thumbnailUrl: string; durationSec: number | null;
  publishedAt: string; channelTitle: string; embeddable: boolean; fetchedAt: string;
};
export type Video = {
  id: number; youtubeId: string; sourceUrl: string;
  status: VideoStatus; positionSec: number; unavailable: boolean; createdAt: string;
  meta: VideoMeta | null; themeIds: number[]; tags: string[];
  memoTimes: number[]; memoCount: number; hasNote: boolean;
  /** 覚えた字幕。「off」か、YouTubeの字幕の印。自動翻訳なら「>言語」が続く（自動生成の英語を日本語に: a.en>ja）。変えたことがなければない */
  captions?: string;
};
export type Theme = { id: number; name: string; parentId: number | null; position: number; videoCount: number };
export type Memo = {
  id: number; videoId: number; timeSec: number | null; body: string; createdAt: string; updatedAt: string;
};
export type Stroke = { tool: 'pen' | 'marker'; color: string; width: number; points: [number, number][] };
export type Note = { videoId: number; rev: number; doc: NoteDoc; updatedAt: string };
export type StopReason = 'quota' | 'login' | 'setup' | 'network' | 'temporary' | 'notFound';
export type ImportResult = {
  added: number; existing: number; unavailable: number; videoIds: number[];
  stopped: null | { reason: StopReason; resetAt?: string };
};
/** 検索で見つけた場所 */
export type Hit = { kind: 'memo' | 'note'; text: string; timeSec: number | null };
export type Found = { videoId: number; hit: Hit | null };