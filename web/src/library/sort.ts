import type { Video } from '../../../shared/types.ts';

export const SORTS = {
  manual: '自分の順番',
  title: '題名順',
  addedNew: '追加日の新しい順',
  addedOld: '追加日の古い順',
  publishedNew: '公開日の新しい順',
  publishedOld: '公開日の古い順',
  short: '短い順',
  long: '長い順',
};
export type SortKey = keyof typeof SORTS;

const collator = new Intl.Collator('ja', { numeric: true });
const compare = (a: string | number, b: string | number) =>
  typeof a === 'string' ? collator.compare(a, String(b)) : a - Number(b);

/** 値が不明な動画は、向きにかかわらず最後に置く */
function by(value: (v: Video) => string | number | null | undefined, direction = 1) {
  return (a: Video, b: Video) => {
    const [x, y] = [value(a) ?? null, value(b) ?? null];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return direction * compare(x, y);
  };
}
const added = (v: Video) => Date.parse(v.createdAt);
const published = (v: Video) => v.meta && Date.parse(v.meta.publishedAt);
const duration = (v: Video) => v.meta?.durationSec;

const ORDER: Record<Exclude<SortKey, 'manual'>, (a: Video, b: Video) => number> = {
  title: by(v => v.customName ?? v.meta?.title),
  // まとめて取り込んだ動画は日時が同じなので、登録の順でそろえる
  addedNew: (a, b) => by(added, -1)(a, b) || b.id - a.id,
  addedOld: (a, b) => by(added)(a, b) || a.id - b.id,
  publishedNew: by(published, -1),
  publishedOld: by(published),
  short: by(duration),
  long: by(duration, -1),
};

export const sortVideos = (videos: Video[], key: SortKey): Video[] =>
  key === 'manual' ? videos : [...videos].sort(ORDER[key]);

const STORAGE_KEY = 'sort';
// ブラウザの設定で保存できないことがある。そのときは記憶せずに動かす
export function loadSort(): SortKey {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved !== null && Object.hasOwn(SORTS, saved) ? saved as SortKey : 'manual';
  } catch { return 'manual'; }
}
export function saveSort(key: SortKey) {
  try { localStorage.setItem(STORAGE_KEY, key); } catch { /* 上の理由で何もしない */ }
}
