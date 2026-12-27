import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { applyCaption, matchCaption, readCaptions, type Caption } from './captions.ts';
import { loadApi, type YTPlayer } from './loadApi.ts';
import { loadCaption, loadSound, saveCaption, saveSound, type Sound } from './preferences.ts';

export type PlayerState = {
  time: number; duration: number; playing: boolean; started: boolean; rate: number; sound: Sound;
  captions: Caption[]; caption: string;
};
export type PlayerHandle = {
  getTime(): number;
  /** その場面から再生する */
  seek(sec: number): void;
  /** 停止中なら、止まったまま移る */
  move(sec: number, final: boolean): void;
  play(): void; pause(): void; setRate(rate: number): void;
  /** 音量と字幕は、次の動画でも同じものを使う */
  setSound(sound: Sound): void; setCaption(id: string): void;
  /** 準備ができるまではnull */
  getState(): PlayerState | null;
};
export type PlayerProblem = 'blocked' | 'gone' | 'offline' | 'other';
export const problemOf = (code: number): PlayerProblem =>
  code === 101 || code === 150 ? 'blocked' : code === 100 ? 'gone' : 'other';

const READY_TIMEOUT = 15_000;
const WATCH = 1000, STALLED = 2; // 再生中に位置が続けて動かなければ、広告とみなす回数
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
  const s = useRef({ player: null as YTPlayer | null, sound: loadSound(), captions: [] as Caption[], caption: '', ready: false, started: false, playing: false, at: props.startSec, seekOnReady: false }).current;
  const useSound = (x: Sound) => { s.player!.setVolume(x.volume); if (x.muted) s.player!.mute(); else s.player!.unMute(); };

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
    setSound: x => { s.sound = x; saveSound(x); if (s.ready) useSound(x); },
    setCaption: id => { s.caption = id; saveCaption(id); applyCaption(s.player!, matchCaption(s.captions, id)); },
    getState: () => s.ready ? {
      time: s.started ? s.player!.getCurrentTime() : s.at, duration: s.player!.getDuration() || 0,
      playing: s.playing, started: s.started, rate: s.player!.getPlaybackRate() || 1,
      sound: s.sound ?? { volume: s.player!.getVolume() ?? 100, muted: s.player!.isMuted() }, captions: s.captions, caption: s.caption,
    } : null,
    pause: () => { if (s.ready) s.player!.pauseVideo(); },
  }), []);

  useEffect(() => {
    const box = host.current!;
    let alive = true;
    // 操作は外のバーで行うので、再生前、広告中、見終わった後のほかはマウスを届けない。届けると題名などが出る
    const deliver = (on: boolean) => { box.dataset.mouse = on ? 'on' : 'off'; };
    deliver(true);
    const click = (e: MouseEvent) => {
      if (e.target !== box || box.dataset.mouse === 'on') return; // プレイヤーの中で押したもの
      if (s.playing) s.player!.pauseVideo(); else s.player!.playVideo();
    };
    box.addEventListener('click', click);
    let before = -1, still = 0;
    const watch = setInterval(() => {
      if (!s.playing) { still = 0; return; }
      const now = s.player!.getCurrentTime();
      still = now === before ? still + 1 : 0;
      before = now;
      deliver(still >= STALLED);
    }, WATCH);
    const findCaptions = () => {
      s.captions = readCaptions(s.player!);
      const c = matchCaption(s.captions, loadCaption());
      s.caption = c?.id ?? '';
      applyCaption(s.player!, c); // YouTube側の設定で出ている字幕も、選択に合わせる
    };
    let timer: ReturnType<typeof setTimeout>;
    const fail = (p: PlayerProblem) => { if (alive) latest.current.onError(p); };
    loadApi().then(YT => {
      if (!alive) return;
      timer = setTimeout(() => fail('offline'), READY_TIMEOUT);
      // 部品は渡した要素を置き換えるので、Reactが管理しない要素を渡す
      const el = box.appendChild(document.createElement('div'));
      s.player = new YT.Player(el, {
        videoId: youtubeId, width: '100%', height: '100%',
        playerVars: { controls: 0, fs: 0, start: Math.floor(s.at), playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            clearTimeout(timer);
            s.ready = true;
            if (s.sound) useSound(s.sound);
            if (s.seekOnReady) { s.player!.seekTo(s.at, true); s.player!.playVideo(); }
          },
          onApiChange: () => { if (alive) findCaptions(); },
          onStateChange: ({ data }: { data: number }) => {
            if (!alive) return;
            if (data !== 3) { s.playing = data === 1; deliver(data !== 1 && data !== 2); } // 3は読み込み待ち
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
      clearInterval(watch);
      box.removeEventListener('click', click);
      clearTimeout(timer);
      try { s.player?.destroy(); } catch { /* 先に画面から外れていれば、片付けるものはない */ }
      box.replaceChildren();
    };
  }, [youtubeId]);
  return <div className="player" ref={host} />;
}
