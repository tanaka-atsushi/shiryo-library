import { useEffect, useRef } from 'react';
import type { Video } from './shared/types.ts';
import { api, type VideoPatch } from './api.ts';
import type { Watching } from './youtubeTab.ts';

/** 開いた直後は、YouTubeも自分の覚えていた字幕に変えることがある。この間は、違っていれば戻す */
const SETTLE = 10_000;

/** 登録済みの動画の字幕を、利用者が変えたら覚え、次に開いたときに戻す。pageは続けて読み取った様子。動画ごとに部品を作り直して使う */
export function useCaptions(
  video: Video, page: Pick<Watching, 'captions' | 'picked'>, restore: (captions: string) => void,
  onSaved: (patch: VideoPatch) => void, onError: (e: unknown) => void,
) {
  const s = useRef({ saved: video.captions, until: 0, picked: false }).current;
  useEffect(() => {
    const { captions, picked } = page;
    if (captions === null) return;
    if (picked) {
      s.picked = true;
      if (captions === s.saved) return;
      s.saved = captions;
      onSaved({ captions });
      api.patchVideo(video.id, { captions }).catch(onError);
    } else if (s.saved !== undefined && !s.picked) {
      s.until ||= Date.now() + SETTLE;
      if (captions !== s.saved && Date.now() < s.until) restore(s.saved);
    }
  }, [page]);
}
