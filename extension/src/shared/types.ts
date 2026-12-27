export type VideoStatus = 'unwatched' | 'watching' | 'watched';
export type VideoMeta = {
  title: string; thumbnailUrl: string; durationSec: number | null;
  publishedAt: string; channelTitle: string; embeddable: boolean; fetchedAt: string;
};
export type Video = {
  id: number; youtubeId: string; sourceUrl: string; customName: string | null;
  status: VideoStatus; positionSec: number; unavailable: boolean; createdAt: string;
  meta: VideoMeta | null; themeIds: number[]; tags: string[];
  memoTimes: number[]; memoCount: number; hasNote: boolean;
};
export type Theme = { id: number; name: string; parentId: number | null; position: number; videoCount: number };
export type Memo = {
  id: number; videoId: number; timeSec: number | null; body: string; createdAt: string; updatedAt: string;
};
export type Stroke = { tool: 'pen' | 'marker'; color: string; width: number; points: [number, number][] };
export type NoteBlock =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'image'; file: string; ratio: number; timeSec: number | null; caption: string; ink: Stroke[] };
export type Note = { videoId: number; rev: number; blocks: NoteBlock[]; updatedAt: string };
export type StopReason = 'quota' | 'key' | 'network' | 'temporary' | 'notFound';
export type ImportResult = {
  added: number; existing: number; unavailable: number; videoIds: number[];
  stopped: null | { reason: StopReason; resetAt?: string };
};
/** 検索で見つけた場所 */
export type Hit = { kind: 'memo' | 'note'; text: string; timeSec: number | null };
export type Found = { videoId: number; hit: Hit | null };