import { useEffect, useRef } from 'react';
import { onLibraryChange } from './changes.ts';

/** ほかの画面での変更に合わせて読み直す。続けて届いたら1回にまとめ、見えていない間は、見えるまで待つ */
export function useLibraryChange(reload: () => void) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, waiting = false;
    const run = () => { if (document.hidden) waiting = true; else { waiting = false; latest.current(); } };
    const shown = () => { if (waiting) run(); };
    const stop = onLibraryChange(() => { clearTimeout(timer); timer = setTimeout(run, 100); });
    document.addEventListener('visibilitychange', shown);
    return () => { clearTimeout(timer); stop(); document.removeEventListener('visibilitychange', shown); };
  }, []);
}
