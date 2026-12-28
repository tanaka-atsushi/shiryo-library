import { useEffect, useRef } from 'react';
import type { Found, Video } from '../shared/types.ts';
import { api } from '../api.ts';

const WAIT = 250;

/** 検索欄。見つけた動画をonFoundへ渡し、語が空ならnullを渡す */
export function SearchBar({ q, videos, onQ, ...p }: {
  q: string; videos: Video[]; onQ: (q: string) => void; onFound: (found: Found[] | null) => void; onError: (e: unknown) => void;
}) {
  const latest = useRef(p);
  latest.current = p;
  const before = useRef(q);
  useEffect(() => {
    const typed = before.current !== q;
    before.current = q;
    if (!q.trim()) { latest.current.onFound(null); return; }
    let old = false; // 打ち直した後に届いた、前の結果は使わない
    const timer = setTimeout(async () => {
      try {
        const found = await api.search(q, videos);
        if (!old) latest.current.onFound(found);
      } catch (e) { if (!old) latest.current.onError(e); }
    }, typed ? WAIT : 0);
    return () => { old = true; clearTimeout(timer); };
  }, [q, videos]);
  return <input type="search" aria-label="検索" placeholder="題名、タグ、メモ、ノートを検索" maxLength={200} value={q}
    onFocus={() => { api.prepareSearch().catch(() => {}); }} onChange={e => onQ(e.target.value)} />; // 読めなければ、探すときに知らせる
}
