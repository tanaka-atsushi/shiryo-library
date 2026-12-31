import type { ImportResult, StopReason, Video, VideoStatus } from './shared/types.ts';

export const STATUS: Record<VideoStatus, string> = { unwatched: '未視聴', watching: '視聴中', watched: '視聴済み' };

export const tagsOf = (videos: Video[]) => [...new Set(videos.flatMap(v => v.tags))].sort((a, b) => a.localeCompare(b, 'ja'));

export const displayName = (v: Video) => v.meta?.title ?? v.sourceUrl;

export function formatTime(sec: number): string {
  const s = Math.floor(sec);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
}

export const importSummary = (r: ImportResult) =>
  `追加${r.added}件、登録済み${r.existing}件、取得不可${r.unavailable}件`;

/** 取り込みが途中で止まったことと、そこまでの件数 */
export const stoppedSummary = (r: ImportResult) => r.stopped ? `${stopMessage(r.stopped)}${r.videoIds.length ? `（${importSummary(r)}まで取り込みました）` : ''}` : '';

const REASONS: Record<StopReason, string> = {
  quota: '本日の取得上限に達しました。',
  key: 'APIキーが未設定か、正しくありません。キーの設定を確かめてください',
  network: 'YouTubeに接続できませんでした。ネット接続を確かめて、もう一度取り込んでください',
  temporary: 'YouTubeが一時的に応答できません。少し待ってから、もう一度取り込んでください',
  notFound: 'プレイリストが見つかりません。非公開の場合は、限定公開に変えてから取り込んでください',
};
export function stopMessage(s: NonNullable<ImportResult['stopped']>): string {
  if (s.reason !== 'quota' || !s.resetAt) return REASONS[s.reason];
  const p = Object.fromEntries(new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(s.resetAt)).map(x => [x.type, x.value]));
  return `${REASONS.quota}${p.month}月${p.day}日 ${p.hour}:${p.minute}以降にもう一度取り込んでください`;
}
