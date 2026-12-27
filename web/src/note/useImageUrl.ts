import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** 画像を表示するURL。読み終わるまでと、見つからないときはundefined */
export function useImageUrl(file: string): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined, alive = true;
    api.image(file).then(blob => { if (alive) setUrl(made = URL.createObjectURL(blob)); }, () => {});
    return () => { alive = false; setUrl(undefined); if (made) URL.revokeObjectURL(made); };
  }, [file]);
  return url;
}
