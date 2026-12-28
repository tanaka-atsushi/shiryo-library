import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from './api.ts';
import { Viewer } from './ink/Viewer.tsx';
import { ConfirmDialog } from './library/dialogs.tsx';
import { useImageUrl } from './note/useImageUrl.ts';
import { pictureIn, withInk } from './shared/noteDoc.ts';
import type { Stroke } from './shared/types.ts';

const GONE = 'この画像は、ノートから外されています';

/** ノートの中の1枚だけを変える。その間に別の画面でノートが変わっていたら、変わった内容に入れ直す。inkがnullなら画像を消す */
async function savePicture(videoId: number, file: string, nth: number, ink: Stroke[] | null) {
  for (let tries = 1; ; tries++) {
    const note = await api.note(videoId), doc = withInk(note.doc, file, nth, ink);
    if (!doc) throw new ApiError('notFound', GONE);
    try { await api.saveNote(videoId, note.rev, doc); return; } catch (e) {
      if (tries === 5 || !(e instanceof ApiError && e.code === 'conflict')) throw e;
    }
  }
}

/** 横のパネルで押した画像を、別の窓で大きく見て書き込む。書いたものはノートへ直接保存し、パネルがそれを読み直す */
export function PictureWindow({ videoId, file, nth, close }: { videoId: number; file: string; nth: number; close: () => void }) {
  const url = useImageUrl(file);
  const [shown, setShown] = useState<{ ratio: number; ink: Stroke[]; round: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState(false);
  // leftは、まだ保存できていない書き込み
  const s = useRef({ left: undefined as Stroke[] | null | undefined, saving: Promise.resolve() }).current;
  useEffect(() => {
    api.note(videoId).then(n => {
      const found = pictureIn(n.doc, file, nth);
      if (found) setShown({ ...found, round: 0 }); else setProblem(GONE);
    }, e => setProblem(e.message));
    const warn = (e: Event) => { if (s.left !== undefined) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /** 1つずつ順番に保存する。待っている間に描き足した分は、まとめて送る */
  const save = () => s.saving = s.saving.then(async () => {
    const ink = s.left;
    if (ink === undefined) return;
    try {
      await savePicture(videoId, file, nth, ink);
      if (s.left === ink) s.left = undefined;
      setProblem('');
    } catch (e) {
      setProblem(`保存できませんでした。${(e as Error).message}`);
    }
  });
  async function finish() {
    const latest = s.left;
    await save();
    // 保存できていなければ、書いた線を残したまま、もう一度出す
    if (s.left === undefined) close();
    else setShown(old => old && { ...old, ink: latest ?? old.ink, round: old.round + 1 });
  }
  if (!shown) return problem && <main className="gone"><p role="alert" className="problem">{problem}</p><button className="second" onClick={close}>閉じる</button></main>;
  return <>
    <Viewer key={shown.round} url={url} ratio={shown.ratio} first={shown.ink} problem={problem} onDelete={() => setAsking(true)} onClose={finish}
      onChange={ink => { s.left = ink; save(); }} />
    {asking && <ConfirmDialog title="画像を削除" message="この画像を、書き込みごとノートから削除します。元に戻せません。" onClose={() => setAsking(false)}
      onOk={() => { s.left = null; finish(); }} />}
  </>;
}
