import { useEffect, useRef } from 'react';
import { onLibraryChange } from './changes.ts';

/** ほかの画面での変更に合わせて読み直す。続けて届いたら1回にまとめる */
export function useLibraryChange(reload: () => void) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onLibraryChange(() => { clearTimeout(timer); timer = setTimeout(() => latest.current(), 100); });
    return () => { clearTimeout(timer); stop(); };
  }, []);
}
