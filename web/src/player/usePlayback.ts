import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Video } from '../../../shared/types.ts';
import { api, type VideoPatch } from '../api.ts';
import type { PlayerHandle } from './Player.tsx';

const EVERY = 5000;

/** 視聴状況と再生位置を記録する。動画ごとに部品を作り直して使う */
export function usePlayback(
  video: Video, player: RefObject<PlayerHandle | null>, onSaved: (patch: VideoPatch) => void, onError: (e: unknown) => void,
) {
  const latest = useRef({ video, onSaved, onError });
  latest.current = { video, onSaved, onError };
  const s = useRef({ timer: undefined as ReturnType<typeof setInterval> | undefined, watching: false, saved: Math.floor(video.positionSec), failing: false }).current;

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
  /** 前回の保存から動いていれば、今の位置を返す */
  function moved(): number | null {
    const sec = s.watching && player.current ? Math.floor(player.current.getTime()) : s.saved;
    if (sec === s.saved) return null;
    return s.saved = sec;
  }
  function savePosition() {
    const positionSec = moved();
    if (positionSec !== null) save({ positionSec });
  }
  const stop = () => clearInterval(s.timer);

  // 離れるときは、画面が消えても届く通信で残す
  const leave = useRef(() => {
    const positionSec = moved();
    if (positionSec === null) return;
    latest.current.onSaved({ positionSec });
    api.patchVideo(video.id, { positionSec }, true).catch(() => {});
  }).current;
  // プレイヤーが片付く前に位置を読むため、useEffectでは遅い
  useLayoutEffect(() => () => { stop(); leave(); }, []);
  useEffect(() => {
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  return {
    onPlay: () => {
      stop();
      s.watching = true;
      s.timer = setInterval(savePosition, EVERY);
      if (latest.current.video.status === 'unwatched') save({ status: 'watching' });
    },
    onPause: () => { stop(); savePosition(); },
    onEnded: () => {
      stop();
      s.watching = false;
      s.saved = 0;
      save({ status: 'watched', positionSec: 0 });
    },
    stop,
  };
}
