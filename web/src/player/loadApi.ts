export type YTPlayer = {
  getCurrentTime(): number; getDuration(): number; getPlaybackRate(): number; setPlaybackRate(rate: number): void; seekTo(sec: number, allowSeekAhead: boolean): void;
  getVolume(): number; setVolume(volume: number): void; isMuted(): boolean; mute(): void; unMute(): void;
  getOption(module: string, option: string): unknown; setOption(module: string, option: string, value: object): void;
  playVideo(): void; pauseVideo(): void; destroy(): void;
};
type YTApi = { Player: new (el: HTMLElement, options: object) => YTPlayer };
declare global { interface Window { YT?: Partial<YTApi>; onYouTubeIframeAPIReady?: () => void } }

const TIMEOUT = 10_000;
let pending: Promise<YTApi> | null = null;

/** YouTube公式の部品を一度だけ読み込む。失敗したら、次に呼ばれたときに読み込み直す */
export function loadApi(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT as YTApi);
  return pending ??= new Promise<YTApi>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => { clearTimeout(timer); pending = null; script.remove(); reject(new Error('YouTube API')); };
    const timer = setTimeout(fail, TIMEOUT);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); pending = null; resolve(window.YT as YTApi); };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = fail;
    document.head.append(script);
  });
}
