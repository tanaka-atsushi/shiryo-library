import type { YTPlayer } from './loadApi.ts';

/** idは「言語」か「言語:種類」。空なら字幕なし */
export type Caption = { id: string; label: string; track: object };
type Track = { languageCode: string; displayName: string; kind?: string; is_translateable?: boolean };

/**
 * 選べる字幕の一覧。
 * YouTubeの説明書にない機能なので、使えなくなっても再生には影響しないようにする
 */
export function readCaptions(player: YTPlayer): Caption[] {
  let tracks: Track[] = [];
  try {
    const list = player.getOption('captions', 'tracklist');
    if (Array.isArray(list)) tracks = list;
  } catch { /* 字幕の仕組みがまだない */ }
  const all: Caption[] = tracks.map(t => ({ id: t.kind ? `${t.languageCode}:${t.kind}` : t.languageCode, label: t.displayName, track: t }));
  const source = tracks.find(t => t.is_translateable);
  if (source && !tracks.some(t => language(t.languageCode) === 'ja')) {
    all.push({ id: 'ja:translated', label: '日本語（自動翻訳）', track: { ...source, translationLanguage: { languageCode: 'ja', languageName: '日本語' } } });
  }
  return all;
}
const language = (id: string) => id.split(/[:-]/)[0];

/** 前に選んだ字幕に合うもの。同じものがなければ、同じ言語から選ぶ */
export const matchCaption = (all: Caption[], id: string): Caption | undefined =>
  id ? all.find(c => c.id === id) ?? all.find(c => language(c.id) === language(id)) : undefined;

export function applyCaption(player: YTPlayer, caption: Caption | undefined) {
  try { player.setOption('captions', 'track', caption?.track ?? {}); } catch { /* 上の理由で何もしない */ }
}
