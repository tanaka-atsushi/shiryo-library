import { linesOf } from '../shared/noteDoc.ts';
import type { Found, Hit, Video } from '../shared/types.ts';
import { changeCount } from './changes.ts';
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

/** 動画ごとの、探す場所。textは、そろえた文字 */
type Places = Map<number, { hit: Hit; text: string }[]>;
async function readPlaces(db: LibraryDb): Promise<Places> {
  const [memos, notes] = await Promise.all([db.getAll('memos'), db.getAll('notes')]);
  const places: Places = new Map();
  const put = (videoId: number, hit: Hit) => {
    const place = { hit, text: fold(hit.text) };
    places.get(videoId)?.push(place) ?? places.set(videoId, [place]);
  };
  for (const m of memos) put(m.videoId, { kind: 'memo', text: m.body, timeSec: m.timeSec });
  for (const n of notes) for (const text of linesOf(n.doc)) put(n.videoId, { kind: 'note', text, timeSec: null });
  return places;
}
/** ノートは書き込みの線も入っていて、読むのに時間がかかる。文字だけを覚えておき、何かが変わるまで使い回す */
const kept = new WeakMap<LibraryDb, { count: number; places: Promise<Places> }>();
/** 探す前に読んでおく。もう読んであれば、すぐ終わる */
export function prepareSearch(db: LibraryDb): Promise<Places> {
  const count = changeCount(), last = kept.get(db);
  if (last?.count === count) return last.places;
  const places = readPlaces(db);
  kept.set(db, { count, places });
  places.catch(() => { if (kept.get(db)?.places === places) kept.delete(db); });
  return places;
}

/** 空白で区切った語を、すべて含む動画を返す。語は別々の欄にあってもよい。hitは、題名などのほかで見つけた場所 */
export async function searchVideos(db: LibraryDb, videos: Video[], q: string, now: Date): Promise<Found[]> {
  const words = [...new Set(fold(q).split(/\s+/).filter(Boolean))];
  if (!words.length) return [];
  const places = await prepareSearch(db);
  const cutoff = metaCutoff(now);
  return videos.flatMap((v): Found[] => {
    const meta = v.meta && v.meta.fetchedAt > cutoff ? [v.meta.title, v.meta.channelTitle] : [];
    const own = fold([v.customName ?? '', ...meta, ...v.tags].join('\n'));
    const missing = words.filter(w => !own.includes(w));
    if (!missing.length) return [{ videoId: v.id, hit: null }];
    let best: { hit: Hit; has: string[] } | undefined;
    const seen = new Set<string>();
    for (const { hit, text } of places.get(v.id) ?? []) {
      const has = missing.filter(w => text.includes(w));
      has.forEach(w => seen.add(w));
      if (has.length > (best?.has.length ?? 0)) best = { hit, has };
    }
    return best && seen.size === missing.length ? [{ videoId: v.id, hit: { ...best.hit, text: snippet(best.hit.text, best.has[0]!) } }] : [];
  });
}
