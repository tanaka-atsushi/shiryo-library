import type { Found, Hit, Video } from '../../../shared/types.ts';
import type { LibraryDb } from './db.ts';
import { metaCutoff } from './videos.ts';

/** 全角と半角、大文字と小文字の違いをなくす */
const fold = (s: string) => s.normalize('NFKC').toLowerCase();
const AROUND = 20, LONG = 80;

/** 語を含む行の、語の前後だけを取り出す */
function snippet(text: string, word: string): string {
  const line = text.split('\n').find(l => fold(l).includes(word)) ?? text;
  if (line.length <= LONG) return line.trim();
  // そろえた文字は長さが変わることがあるので、元の文字のどこまでで語がそろうかを調べる
  let low = 0, high = line.length;
  while (low < high) { const mid = (low + high) >> 1; if (fold(line.slice(0, mid)).includes(word)) high = mid; else low = mid + 1; }
  const from = Math.max(0, low - word.length - AROUND), to = from + LONG;
  return `${from ? '…' : ''}${line.slice(from, to)}${to < line.length ? '…' : ''}`;
}

/** 空白で区切った語を、すべて含む動画を返す。語は別々の欄にあってもよい。hitは、題名などのほかで見つけた場所 */
export async function searchVideos(db: LibraryDb, videos: Video[], q: string, now: Date): Promise<Found[]> {
  const words = [...new Set(fold(q).split(/\s+/).filter(Boolean))];
  if (!words.length) return [];
  const [memos, notes] = await Promise.all([db.getAll('memos'), db.getAll('notes')]);
  const places = new Map<number, Hit[]>();
  const put = (videoId: number, hit: Hit) => { places.get(videoId)?.push(hit) ?? places.set(videoId, [hit]); };
  for (const m of memos) put(m.videoId, { kind: 'memo', text: m.body, timeSec: m.timeSec });
  for (const n of notes) for (const b of n.blocks) {
    put(n.videoId, b.kind === 'text' ? { kind: 'note', text: b.text, timeSec: null } : { kind: 'note', text: b.caption, timeSec: b.timeSec });
  }
  const cutoff = metaCutoff(now);
  return videos.flatMap((v): Found[] => {
    const meta = v.meta && v.meta.fetchedAt > cutoff ? [v.meta.title, v.meta.channelTitle] : [];
    const own = fold([v.customName ?? '', ...meta, ...v.tags].join('\n'));
    const missing = words.filter(w => !own.includes(w));
    if (!missing.length) return [{ videoId: v.id, hit: null }];
    let best: { hit: Hit; has: string[] } | undefined;
    const seen = new Set<string>();
    for (const hit of places.get(v.id) ?? []) {
      const text = fold(hit.text), has = missing.filter(w => text.includes(w));
      has.forEach(w => seen.add(w));
      if (has.length > (best?.has.length ?? 0)) best = { hit, has };
    }
    return best && seen.size === missing.length ? [{ videoId: v.id, hit: { ...best.hit, text: snippet(best.hit.text, best.has[0]!) } }] : [];
  });
}
