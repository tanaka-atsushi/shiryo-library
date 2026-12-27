import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { loadApi, type YTPlayer } from './loadApi.ts';
import { watchMouse } from './mouse.ts';

export type PlayerState = { time: number; duration: number; playing: boolean; started: boolean; rate: number; controlsOpen: boolean };
export type PlayerHandle = {
  getTime(): number;
  /** その場面から再生する */
  seek(sec: number): void;
  /** 停止中なら、止まったまま移る */
  move(sec: number, final: boolean): void;
  play(): void; pause(): void; setRate(rate: number): void;
  /** マウスが離れるまで、YouTubeの操作部分を使えるようにする */
  openControls(on: boolean): void;
  /** 準備ができるまではnull */
  getState(): PlayerState | null;
};
export type PlayerProblem = 'blocked' | 'gone' | 'offline' | 'other';
export const problemOf = (code: number): PlayerProblem =>
  code === 101 || code === 150 ? 'blocked' : code === 100 ? 'gone' : 'other';

const READY_TIMEOUT = 15_000;
type Props = {
  youtubeId: string; startSec: number; ref: Ref<PlayerHandle>;
  onPlay: () => void; onPause: () => void; onEnded: () => void; onError: (p: PlayerProblem) => void;
};

/** YouTube公式の埋め込みプレイヤー。規約により、この上に部品を重ねない */
export function Player(props: Props) {
  const { youtubeId, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  // 再生を始めるまでは、始める予定の位置を今の位置として扱う
  const s = useRef({ player: null as YTPlayer | null, mouse: null as ReturnType<typeof watchMouse> | null, ready: false, started: false, playing: false, at: props.startSec, seekOnReady: false }).current;

  useImperativeHandle(ref, () => ({
    getTime: () => s.started ? s.player!.getCurrentTime() : s.at,
    seek: sec => {
      s.at = sec;
      if (!s.ready) { s.seekOnReady = true; return; }
      s.player!.seekTo(sec, true);
      s.player!.playVideo();
    },
    move: (sec, final) => { s.at = sec; if (s.ready) s.player!.seekTo(sec, final); },
    play: () => { if (s.ready) s.player!.playVideo(); },
    setRate: rate => { if (s.ready) s.player!.setPlaybackRate(rate); },
    openControls: on => s.mouse?.open(on),
    getState: () => s.ready ? {
      time: s.started ? s.player!.getCurrentTime() : s.at, duration: s.player!.getDuration() || 0,
      playing: s.playing, started: s.started, rate: s.player!.getPlaybackRate() || 1, controlsOpen: s.mouse!.isOpen(),
    } : null,
    pause: () => { if (s.ready) s.player!.pauseVideo(); },
  }), []);

  useEffect(() => {
    const box = host.current!;
    let alive = true;
    const mouse = s.mouse = watchMouse(box, () => { if (s.playing) s.player!.pauseVideo(); else s.player!.playVideo(); });
    let timer: ReturnType<typeof setTimeout>;
    const fail = (p: PlayerProblem) => { if (alive) latest.current.onError(p); };
    loadApi().then(YT => {
      if (!alive) return;
      timer = setTimeout(() => fail('offline'), READY_TIMEOUT);
      // 部品は渡した要素を置き換えるので、Reactが管理しない要素を渡す
      const el = box.appendChild(document.createElement('div'));
      s.player = new YT.Player(el, {
        videoId: youtubeId, width: '100%', height: '100%',
        playerVars: { start: Math.floor(s.at), playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            clearTimeout(timer);
            s.ready = true;
            if (s.seekOnReady) { s.player!.seekTo(s.at, true); s.player!.playVideo(); }
          },
          onStateChange: ({ data }: { data: number }) => {
            if (!alive) return;
            mouse.state(data);
            if (data !== 3) s.playing = data === 1; // 3は読み込み待ち
            if (data === 1) { s.started = true; latest.current.onPlay(); }
            else if (data === 2) latest.current.onPause();
            else if (data === 0) latest.current.onEnded();
          },
          onError: ({ data }: { data: number }) => fail(problemOf(data)),
        },
      });
    }, () => fail('offline'));
    return () => {
      alive = false;
      mouse.dispose();
      clearTimeout(timer);
      try { s.player?.destroy(); } catch { /* 先に画面から外れていれば、片付けるものはない */ }
      box.replaceChildren();
    };
  }, [youtubeId]);
  return <div className="player" ref={host} />;
}
