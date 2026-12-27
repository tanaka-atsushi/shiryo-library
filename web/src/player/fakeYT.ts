import { act } from '@testing-library/react';

/** 単体テスト用の、模擬のプレイヤー */
export function installYT() {
  const players: any[] = [];
  const Player = vi.fn(function (this: any, el: HTMLElement, opts: any) {
    Object.assign(this, {
      el, opts, time: 0, rate: 1, getDuration: () => 600,
      getPlaybackRate: () => this.rate, setPlaybackRate: vi.fn((r: number) => { this.rate = r; }),
      getCurrentTime: () => this.time, seekTo: vi.fn((t: number) => { this.time = t; }), playVideo: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    });
    players.push(this);
  });
  (window as any).YT = { Player };
  const last = () => players.at(-1);
  const state = (data: number) => act(async () => last().opts.events.onStateChange({ data }));
  return {
    Player, last, ready: () => act(async () => last().opts.events.onReady()),
    play: () => state(1), pause: () => state(2), end: () => state(0),
    fail: (data: number) => act(async () => last().opts.events.onError({ data })),
    /** 時計と再生位置をいっしょに進める */
    advance: async (ms: number) => { last().time += ms / 1000; await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); },
    remove: () => { delete (window as any).YT; },
  };
}
