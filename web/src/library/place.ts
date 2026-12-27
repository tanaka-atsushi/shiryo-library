import type { VideoStatus } from '../../../shared/types.ts';
import type { Tab } from './detail.tsx';
import type { View } from './ThemeNav.tsx';

/** 見ていた場所。同じタブで動画を見て「戻る」で帰ったときに使う。タブごとに分かれ、タブを閉じると消える */
export type Place = { view: View; status: VideoStatus | ''; tag: string; selected: number | null; tab: Tab; q: string };
const START: Place = { view: 'all', status: '', tag: '', selected: null, tab: 'note', q: '' };

export function loadPlace(): Place {
  try { return { ...START, ...JSON.parse(sessionStorage.getItem('place') ?? '{}') }; } catch { return START; }
}
export function savePlace(place: Place) {
  try { sessionStorage.setItem('place', JSON.stringify(place)); } catch { /* 覚えられなくても、整理は続けられるようにする */ }
}
