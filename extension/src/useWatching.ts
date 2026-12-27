import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Video } from '../../shared/types.ts';
import { api, type VideoPatch } from '../../web/src/api.ts';
import type { Watching } from './youtubeTab.ts';

const EVERY = 5000;

/** YouTubeで見ている登録済みの動画の、視聴状況と再生位置を記録する。pageは続けて読み取った様子。動画ごとに部品を作り直して使う */
export function useWatching(
  video: Video, page: Pick<Watching, 'time' | 'playing' | 'ended'>, onSaved: (patch: VideoPatch) => void, onError: (e: unknown) => void,
  /** パネルが閉じる前に呼ぶと、今の位置を保存し終えるまで待てる */
  finish?: RefObject<(() => Promise<void>) | null>,
) {
  const s = useRef({ playing: false, watched: false, ended: false, time: 0, saved: Math.floor(video.positionSec), savedAt: 0, failing: false }).current;
  const latest = useRef({ onSaved, onError });
  latest.current = { onSaved, onError };

  async function save(patch: VideoPatch) {
    latest.current.onSaved(patch);
    try {
      await api.patchVideo(video.id, patch);
      s.failing = false;
    } catch (e) {
      if (!s.failing) latest.current.onError(e);
      s.failing = true;
    }
  }
  /** 開いただけで再生していない動画の、前の位置を消さない */
  const savePosition = useRef(async () => {
    const positionSec = Math.floor(s.time);
    s.savedAt = Date.now();
    if (!s.watched || s.ended || positionSec === s.saved) return;
    s.saved = positionSec;
    await save({ positionSec });
  }).current;

  useEffect(() => {
    if (page.time === null) return;
    s.time = page.time;
    if (page.ended && (s.watched || page.playing)) {
      if (!s.ended) { s.saved = 0; save({ status: 'watched', positionSec: 0 }); }
      s.ended = true;
    } else if (page.playing) {
      s.ended = false;
      if (!s.playing) {
        s.savedAt = Date.now();
        if (video.status === 'unwatched') save({ status: 'watching' });
      } else if (Date.now() - s.savedAt >= EVERY) savePosition();
      s.watched = true;
    } else if (s.playing) savePosition();
    s.playing = page.playing;
  }, [page]);

  useLayoutEffect(() => {
    window.addEventListener('pagehide', savePosition);
    if (finish) finish.current = savePosition;
    return () => { if (finish) finish.current = null; window.removeEventListener('pagehide', savePosition); savePosition(); };
  }, []);
}
