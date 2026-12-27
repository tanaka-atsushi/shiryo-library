import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** 画像を表示するURL。読み終わるまでと、見つからないときはundefined */
export function useImageUrl(file: string): string | undefined {
  const [image, setImage] = useState(() => api.image(file));
  const [asked, setAsked] = useState(file);
  const [made, setMade] = useState<string>();
  if (asked !== file) { setAsked(file); setImage(api.image(file)); setMade(undefined); }
  useEffect(() => {
    if (typeof image === 'string') return;
    let url: string | undefined, alive = true;
    image.then(blob => { if (alive) setMade(url = URL.createObjectURL(blob)); }, () => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [image]);
  return typeof image === 'string' ? image : made;
}
