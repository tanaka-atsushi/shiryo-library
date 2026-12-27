import type { Stroke } from './types.ts';

export const COLORS: Record<string, string> = {
  赤: '#e0263c', 青: '#1f6fe0', 緑: '#17924f', 黄: '#ffd800', 黒: '#111111', 白: '#ffffff',
};
/** 横幅を1000としたときの、細・中・太 */
export const WIDTHS: Record<Stroke['tool'], [number, number, number]> = { pen: [3, 6, 12], marker: [18, 30, 48] };
