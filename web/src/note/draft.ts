import type { NoteBlock } from '../../../shared/types.ts';

/** 保存が終わるまでの下書き。閉じる間際でも必ず書けるよう、待たずに書けるlocalStorageに置く */
export type Draft = { rev: number; blocks: NoteBlock[] };
const name = (videoId: number) => `note-draft-${videoId}`;

/** revは、書き始めたときのノートの版 */
export function saveDraft(videoId: number, draft: Draft) {
  try { localStorage.setItem(name(videoId), JSON.stringify(draft)); } catch { /* 空きがなくても、普段の保存は続ける */ }
}
export const dropDraft = (videoId: number) => localStorage.removeItem(name(videoId));

export function readDraft(videoId: number): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(name(videoId)) ?? 'null');
    return Number.isInteger(d?.rev) && Array.isArray(d.blocks) ? d : null;
  } catch { return null; }
}

/** 下書きだけにあり、まだノートに保存されていないかもしれない画像 */
export function draftImages(): Set<string> {
  const ids = Object.keys(localStorage).flatMap(key => /^note-draft-(\d+)$/.exec(key)?.[1] ?? []);
  return new Set(ids.flatMap(id => readDraft(Number(id))?.blocks ?? []).flatMap(b => b?.kind === 'image' ? [b.file] : []));
}

/** 控えから戻すと番号の指す動画が変わるので、ノートとメモの下書きをすべて捨てる */
export function dropAllDrafts() {
  for (const key of Object.keys(localStorage)) if (/^(note|memo)-draft-/.test(key)) localStorage.removeItem(key);
}
