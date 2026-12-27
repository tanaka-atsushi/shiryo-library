export type Sound = { volume: number; muted: boolean };
const SOUND = 'sound', CAPTION = 'caption';

// 記憶できない設定のブラウザでも、その場の操作はできるようにする
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 上の理由で何もしない */ } };

/** 前に選んだ音量。まだ選んでいなければnull */
export function loadSound(): Sound | null {
  try {
    const s = JSON.parse(read(SOUND) ?? 'null');
    return s && s.volume >= 0 && s.volume <= 100 && typeof s.muted === 'boolean' ? { volume: s.volume, muted: s.muted } : null;
  } catch { return null; }
}
export const saveSound = (s: Sound) => write(SOUND, JSON.stringify(s));

/** 前に選んだ字幕。空なら字幕なし */
export const loadCaption = () => read(CAPTION) ?? '';
export const saveCaption = (id: string) => write(CAPTION, id);
