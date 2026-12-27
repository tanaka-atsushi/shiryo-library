import { useEffect, useRef, useState, type RefObject } from 'react';
import { formatTime } from '../format.ts';
import type { PlayerHandle, PlayerState } from './Player.tsx';

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const FRAME = 1 / 30; // 動画のコマ数は取得できないため、30コマ/秒とみなす
const EVERY = 200;
const HOLD = 500;

/**
 * 映像の下に置く操作バー。
 * YouTube側の操作部分は出さない設定なので、再生中の操作はすべてここで行う
 */
export function Controls({ player, full, onFull }: { player: RefObject<PlayerHandle | null>; full: boolean; onFull: () => void }) {
  const [now, setNow] = useState<PlayerState | null>(null);
  const held = useRef({ sec: 0, until: 0 }); // 移動の直後は古い位置が返ることがあるので、少しの間は移動先を使う
  const dragging = useRef(false);

  const refresh = () => {
    const s = player.current?.getState() ?? null;
    setNow(s && { ...s, time: Date.now() < held.current.until ? held.current.sec : s.time });
  };
  useEffect(() => {
    const timer = setInterval(refresh, EVERY);
    return () => clearInterval(timer);
  }, []);

  function move(sec: number, final = true) {
    held.current = { sec, until: Date.now() + HOLD };
    player.current?.move(sec, final);
    refresh();
  }
  function step(by: number) {
    const s = player.current?.getState();
    if (!s) return;
    if (s.playing) player.current!.pause();
    const from = Date.now() < held.current.until ? held.current.sec : s.time;
    move(Math.min(Math.max(from + by, 0), s.duration));
  }
  function drop(sec: number) {
    if (!dragging.current) return;
    dragging.current = false;
    move(sec);
  }
  const sound = now?.sound ?? { volume: 100, muted: false };
  const change = (next: typeof sound) => { player.current?.setSound(next); refresh(); };
  const time = now?.time ?? 0, duration = now?.duration ?? 0;
  return (
    <div className="controls">
      <input type="range" aria-label="再生位置" aria-valuetext={formatTime(time)} min={0} max={Math.floor(duration)} step={1}
        value={Math.floor(time)} disabled={!duration}
        onPointerDown={() => { dragging.current = true; }}
        onChange={e => move(Number(e.target.value), !dragging.current)}
        onPointerUp={e => drop(Number(e.currentTarget.value))} onPointerCancel={e => drop(Number(e.currentTarget.value))} />
      <div className="row">
        <button className="primary" disabled={!now} onClick={() => now?.playing ? player.current?.pause() : player.current?.play()}>
          {now?.playing ? '停止' : '再生'}</button>
        <button className="second" disabled={!now?.started} onClick={() => step(-FRAME)}>コマ戻し</button>
        <button className="second" disabled={!now?.started} onClick={() => step(FRAME)}>コマ送り</button>
        <select aria-label="再生速度" value={now?.rate ?? 1} disabled={!now}
          onChange={e => { player.current?.setRate(Number(e.target.value)); }}>
          {RATES.map(r => <option key={r} value={r}>{r === 1 ? '標準の速さ' : `${r}倍速`}</option>)}
        </select>
        <span className="clock">{formatTime(time)} / {formatTime(duration)}</span>
      </div>
      <div className="row">
        <button className="second" disabled={!now} onClick={() => change({ ...sound, muted: !sound.muted })}>{sound.muted ? '消音を解除' : '消音'}</button>
        <input type="range" className="volume" aria-label="音量" min={0} max={100} step={1} disabled={!now}
          value={sound.muted ? 0 : sound.volume} onChange={e => change({ volume: Number(e.target.value), muted: false })} />
        <select aria-label="字幕" value={now?.caption ?? ''} disabled={!now?.captions.length}
          onChange={e => { player.current?.setCaption(e.target.value); refresh(); }}>
          <option value="">字幕なし</option>
          {now?.captions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <button className="second full" onClick={onFull}>{full ? '全画面を終える' : '全画面'}</button>
      </div>
    </div>
  );
}
